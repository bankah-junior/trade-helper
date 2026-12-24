import { ipcMain, BrowserWindow, app, shell } from 'electron'
import path from 'path'
import { execFile } from 'child_process'
import { IPC } from './types'
import type { Trade, JournalEntry, AppSettings, Mt5Position, Mt5CloseResult, UnlockReason } from './types'
import { getPriceAlertTargets, hasReachedPriceAlert, isPriceAlertMode, resolvePriceSymbol } from './priceAlert'
import type { BiQuoteTick } from './priceFeed'
import { stopBiQuoteFeed, subscribeToBiQuote } from './priceFeed'
import {
  saveTrade, getActiveTrade, getAllTrades, updateTrade,
  saveJournal, getAllJournal, deleteJournalEntries,
  getSettings, setSettings,
} from './db'
import { activateLock, releaseLock, resumeLock, getLockState, isLockActive, runUnlockCountdown } from './lockManager'
import {
  clearMt5LockTarget, killMt5, launchMt5, isMt5Running, listMt5Instances,
  launchHiddenMt5, startMt5Blocker, stopMt5Blocker,
} from './processManager'
import {
  getMainWindow, getOverlayWindow, getWidgetWindow, getTimerWindow,
  createOverlayWindow, destroyOverlayWindow,
  createWidgetWindow, destroyWidgetWindow,
  showWidgetWindow, hideWidgetWindow,
  createTimerWindow, destroyTimerWindow,
  createDetectionWindow, updateDetectionWindow, closeDetectionWindow,
  createJournalWindow,
  broadcastToOverlays,
  resizeWidgetWindow,
} from './main'

const isE2ETest = !app.isPackaged && process.env.TRADE_HELPER_E2E === '1'

// ── Python bridge ─────────────────────────────────────────────────────────────

// The bridge explains failures as JSON on stdout
function bridgeError(stdout: string): string | null {
  try {
    const { error } = JSON.parse(stdout.trim()) as { error?: unknown }
    return typeof error === 'string' ? error : null
  } catch { return null }
}

function runBridge(args: string[], terminalPath?: string | null, timeout = 10_000): Promise<unknown> {
  const { pythonPath } = getSettings()
  const scriptPath = app.isPackaged
    ? path.join(process.resourcesPath, 'scripts', 'mt5_bridge.py')
    : path.join(__dirname, '../scripts/mt5_bridge.py')
  const bridgeArgs = terminalPath ? [...args, '--terminal', terminalPath] : args

  return new Promise((resolve) => {
    execFile(pythonPath, [scriptPath, ...bridgeArgs], { timeout }, (err, stdout, stderr) => {
      if (err) { resolve({ error: bridgeError(stdout) ?? (stderr || err.message) }); return }
      try {
        const result: unknown = JSON.parse(stdout.trim())
        if (terminalPath && Array.isArray(result)) {
          resolve(result.map(position => ({ ...position, mt5InstancePath: terminalPath })))
        } else resolve(result)
      }
      catch { resolve({ error: `Could not parse MT5 response: ${stdout}` }) }
    })
  })
}

async function runBridgeForRunningInstances(args: string[]): Promise<unknown> {
  const instances = await listMt5Instances()
  const terminalPaths = [...new Set(instances.map(instance => instance.executablePath))]
  if (terminalPaths.length === 0) return []

  const results = await Promise.all(terminalPaths.map(terminalPath => runBridge(args, terminalPath)))
  const positions: Mt5Position[] = []
  const errors: string[] = []
  for (const result of results) {
    if (Array.isArray(result)) positions.push(...result as Mt5Position[])
    else if (result && typeof result === 'object' && 'error' in result) {
      errors.push(String((result as { error: unknown }).error))
    }
  }
  if (positions.length > 0 && errors.length > 0) {
    console.error('Some MT5 instances could not be polled:', errors.join('; '))
  }
  return positions.length || errors.length === 0
    ? positions
    : { error: errors.join('; ') }
}

// ── Background poller ─────────────────────────────────────────────────────────

let pollTimer: ReturnType<typeof setInterval> | null = null
let knownTickets = new Map<string, { stopLoss: number; takeProfit: number }>()
let initialScanDone = false
let priceStreamSymbol: string | null = null

function handleBiQuoteTick(expectedSymbol: string, tick: BiQuoteTick) {
  const trade = getActiveTrade()
  const mode = trade?.priceAlertMode
  if (!trade || !isPriceAlertMode(mode)) return

  const mappings = getSettings().priceSymbolMappings ?? {}
  const quoteSymbol = resolvePriceSymbol(trade.symbol, mappings)
  if (quoteSymbol.toUpperCase() !== expectedSymbol.toUpperCase()) return

  const age = tick.timestamp ? (Date.now() - Date.parse(tick.timestamp)) / 1000 : null
  if (tick.stale === true || tick.marketState?.toLowerCase() === 'closed' ||
      (typeof tick.quoteAgeSeconds === 'number' && tick.quoteAgeSeconds > 30) ||
      (age !== null && (!Number.isFinite(age) || age > 30))) {
    broadcastToOverlays(IPC.PRICE_FEED_ERROR, `BiQuote has no fresh price for ${quoteSymbol}.`)
    return
  }
  if (!Number.isFinite(tick.bid) || tick.bid <= 0 ||
      !Number.isFinite(tick.ask) || tick.ask <= 0) {
    broadcastToOverlays(IPC.PRICE_FEED_ERROR, `BiQuote returned invalid prices for ${quoteSymbol}.`)
    return
  }

  const price = trade.direction === 'BUY' ? tick.bid : tick.ask
  broadcastToOverlays(IPC.PRICE_UPDATE, { price, symbol: quoteSymbol })
  const targets = getPriceAlertTargets(trade)
  const previousEvents = Array.isArray(trade.priceAlertEvents) ? trade.priceAlertEvents : []
  const triggeredTargets = new Set(previousEvents.map(event => event.target))
  if (trade.priceAlertTriggered && previousEvents.length === 0 && targets[0]) {
    triggeredTargets.add(targets[0].target)
  }
  const reachedEvents = targets
    .filter(({ target }) => !triggeredTargets.has(target) && hasReachedPriceAlert(trade, price, target))
    .map(({ target }) => ({ price, target, mode }))
  if (reachedEvents.length === 0) return

  updateTrade(trade.id, {
    priceAlertTriggered: true,
    priceAlertTriggeredPrice: price,
    priceAlertEvents: [...previousEvents, ...reachedEvents],
  })
  for (const event of reachedEvents) broadcastToOverlays(IPC.PRICE_ALERT, event)
  shell.beep()
}

function stopPriceStream() {
  priceStreamSymbol = null
  void stopBiQuoteFeed().catch(error => console.error('Could not stop BiQuote stream:', error))
}

function ensurePriceStream(trade: Trade) {
  if (!isPriceAlertMode(trade.priceAlertMode) || getPriceAlertTargets(trade).length === 0) {
    if (priceStreamSymbol) stopPriceStream()
    return
  }

  const quoteSymbol = resolvePriceSymbol(trade.symbol, getSettings().priceSymbolMappings ?? {})
  if (priceStreamSymbol === quoteSymbol) return
  priceStreamSymbol = quoteSymbol
  void subscribeToBiQuote(
    quoteSymbol,
    tick => handleBiQuoteTick(quoteSymbol, tick),
    error => {
      if (priceStreamSymbol === quoteSymbol) priceStreamSymbol = null
      broadcastToOverlays(IPC.PRICE_FEED_ERROR, `BiQuote connection failed for ${quoteSymbol}: ${error}`)
    },
  ).catch(error => {
    if (priceStreamSymbol === quoteSymbol) priceStreamSymbol = null
    const message = error instanceof Error ? error.message : String(error)
    broadcastToOverlays(IPC.PRICE_FEED_ERROR, `BiQuote connection failed for ${quoteSymbol}: ${message}`)
  })
}

// ── Trade check while locked ──────────────────────────────────────────────────
// Only a running terminal can say whether the trade has closed, so the blocker is
// paused while MT5 runs hidden. Checks are spaced out to keep MT5 closed otherwise.

const TRADE_CHECK_INTERVAL_MS = 60_000
const TRADE_CHECK_WAIT_SECONDS = 15      // for the terminal to sync with the broker
const TRADE_CHECK_TIMEOUT_MS = 40_000    // for the whole check, including MT5 starting

let tradeCheck: { tradeId: string; result: Promise<TradeCheckResult> } | null = null
let lastTradeCheckAt = 0

type TradeCheckResult = Mt5CloseResult | { error: string }

async function inspectTrade(trade: Trade): Promise<TradeCheckResult> {
  try {
    stopMt5Blocker()
    if (trade.mt5InstancePath) await launchHiddenMt5(trade.mt5InstancePath)
    return await runBridge([
      'check_closed', String(trade.ticket ?? 0),
      String(trade.entryPrice), trade.direction, trade.symbol, String(TRADE_CHECK_WAIT_SECONDS),
    ], trade.mt5InstancePath, TRADE_CHECK_TIMEOUT_MS) as TradeCheckResult
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  } finally {
    lastTradeCheckAt = Date.now()
    tradeCheck = null
    // Leave MT5 alone if the lock was released meanwhile
    if (isLockActive(trade.id)) startMt5Blocker()
  }
}

/** Checks the locked trade, joining a check already under way, and releases the lock if it closed. */
async function checkLockedTrade(trade: Trade): Promise<TradeCheckResult> {
  while (tradeCheck && tradeCheck.tradeId !== trade.id) await tradeCheck.result
  tradeCheck ??= { tradeId: trade.id, result: inspectTrade(trade) }
  const result = await tradeCheck.result

  // Stay locked unless MT5's deal history confirms the position closed
  if ('error' in result) {
    if (isLockActive(trade.id)) console.error('Could not check the locked trade:', result.error)
  } else if (result.closed === true) {
    const reason: UnlockReason =
      result.reason === 'tp_hit' ? 'tp_hit' :
      result.reason === 'sl_hit' ? 'sl_hit' : 'manual_close'
    await releaseLock(trade.id, reason, `Auto-detected: ${reason.replace('_', ' ')}`, false, result.profit)
  }
  return result
}

let newPositionPollBusy = false

function startPoller() {
  if (isE2ETest) return
  if (pollTimer) return
  knownTickets.clear()
  initialScanDone = false

  pollTimer = setInterval(async () => {
    const lockState = getLockState()

    // ── While locked: watch for auto-close (SL/TP hit) ───────────────────────
    if (lockState.isLocked && lockState.tradeId) {
      const trade = getActiveTrade()
      if (!trade) return

      ensurePriceStream(trade)

      const lastCheck = Math.max(lastTradeCheckAt, lockState.lockedAt ?? 0)
      if (tradeCheck || managementActive || Date.now() - lastCheck < TRADE_CHECK_INTERVAL_MS) return
      await checkLockedTrade(trade)
      return
    }

    if (priceStreamSymbol) stopPriceStream()

    // ── Not locked: watch for new positions ───────────────────────────────────
    if (newPositionPollBusy) return
    newPositionPollBusy = true
    const result = await runBridgeForRunningInstances(['poll'])
      .catch((error: unknown) => ({ error: String(error) }))
      .finally(() => { newPositionPollBusy = false }) as Mt5Position[] | { error: string }
    if ('error' in result || getLockState().isLocked) return

    if (!initialScanDone) {
      for (const pos of result) knownTickets.set(`${pos.mt5InstancePath ?? ''}:${pos.ticket}`, { stopLoss: pos.stopLoss, takeProfit: pos.takeProfit })
      initialScanDone = true
      return
    }

    for (const pos of result) {
      const ticketKey = `${pos.mt5InstancePath ?? ''}:${pos.ticket}`
      const known = knownTickets.get(ticketKey)
      knownTickets.set(ticketKey, { stopLoss: pos.stopLoss, takeProfit: pos.takeProfit })
      if (!known) {
        createDetectionWindow(pos, false)
        continue
      }
      if (pos.stopLoss === known.stopLoss && pos.takeProfit === known.takeProfit) continue
      if (updateDetectionWindow(pos)) continue

      // Moving an existing stop doesn't reopen the popup, or a trailing stop would do so constantly
      const stopLossAdded = known.stopLoss <= 0 && pos.stopLoss > 0
      const takeProfitSet = pos.takeProfit > 0 && pos.takeProfit !== known.takeProfit
      if (stopLossAdded || takeProfitSet) createDetectionWindow(pos, true)
    }

    const currentTickets = new Set(result.map(p => `${p.mt5InstancePath ?? ''}:${p.ticket}`))
    for (const ticketKey of knownTickets.keys()) {
      if (!currentTickets.has(ticketKey)) knownTickets.delete(ticketKey)
    }
  }, 5000)
}

function stopPoller() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
  knownTickets.clear()
  initialScanDone = false
}

// ── Management window ─────────────────────────────────────────────────────────

let managementActive = false   // from the request until the window ends

function relock(lockStyle: AppSettings['lockStyle']) {
  // The blocker closes the terminal; releaseLock stops it
  startMt5Blocker()
  if (lockStyle === 'fullscreen') createOverlayWindow()
  else showWidgetWindow()
}

async function runManagementWindow(trade: Trade, action: string): Promise<void> {
  const { managementCountdownSeconds, lockStyle } = getSettings()

  stopMt5Blocker()

  // Hide whichever lock UI is active
  if (lockStyle === 'fullscreen') destroyOverlayWindow()
  else hideWidgetWindow()

  const launch = await launchMt5(trade.mt5InstancePath)
  if (!launch.success) {
    console.error(launch.message)
    if (isLockActive(trade.id)) relock(lockStyle)
    return
  }
  if (!isLockActive(trade.id)) return
  createTimerWindow(trade.symbol, action)

  await new Promise<void>((resolve) => {
    let remaining = managementCountdownSeconds
    const interval = setInterval(() => {
      remaining--
      getTimerWindow()?.webContents.send('management:tick', remaining)
      if (remaining <= 0 || !isLockActive(trade.id)) { clearInterval(interval); resolve() }
    }, 1000)
  })

  destroyTimerWindow()
  // The lock may have been released during the window; re-locking then would block MT5 for good
  if (isLockActive(trade.id)) relock(lockStyle)
}

// Changing these during a lock would weaken it
const LOCK_SETTINGS = [
  'unlockCountdownSeconds', 'managementCountdownSeconds', 'mt5LockScope', 'mt5ProcessName', 'lockStyle',
] as const satisfies readonly (keyof AppSettings)[]

// Settles once a lock left over from the last run is back in place
let resumed: Promise<void> = Promise.resolve()

// ── IPC handlers ──────────────────────────────────────────────────────────────

export function setupIpcHandlers() {

  ipcMain.handle(IPC.LOCK_START, async (_e, tradeId: string, scheduledUnlockAt: number | null) => {
    if (isE2ETest) {
      return { success: true, message: 'Test lock simulated; no MT5 process was touched.' }
    }
    const trade = getAllTrades().find(candidate => candidate.id === tradeId)
    return activateLock(tradeId, scheduledUnlockAt, trade?.mt5InstancePath)
  })

  ipcMain.handle(IPC.LOCK_RELEASE, async (_e, tradeId: string, reason: string, note: string, brokeDisc: boolean) => {
    if (isE2ETest) {
      // The test lock is simulated, so only the journal prompt needs to follow
      createJournalWindow(tradeId, reason as UnlockReason, null)
      return { success: true }
    }
    const { unlockCountdownSeconds } = getSettings()
    // Countdown runs in main process — no window reference needed, fixes the freeze
    await runUnlockCountdown(unlockCountdownSeconds)
    return releaseLock(tradeId, reason as UnlockReason, note, brokeDisc === true)
  })

  ipcMain.handle(IPC.LOCK_STATUS, async () => {
    if (isE2ETest) return { ...getLockState(), isLocked: getActiveTrade() !== null, autoUnlockTimer: null }
    await resumed
    // Timers can't be sent to a window
    return { ...getLockState(), autoUnlockTimer: null }
  })

  // Management — close overlay, resume MT5, show timer, re-lock when done
  ipcMain.handle(IPC.MANAGEMENT_START, async (_e, action: string) => {
    const trade = getActiveTrade()
    if (!trade) return { success: false, error: 'No active trade' }

    if (managementActive) return { success: false, error: 'MT5 is already being unlocked.' }
    managementActive = true
    let started = false
    try {
      // Profit gate: MT5 only opens once it has confirmed the trade is in profit
      const check = await checkLockedTrade(trade)
      if ('error' in check) return { success: false, error: `Could not check your profit: ${check.error}` }
      if (check.closed) return { success: false, error: 'This trade has already closed.' }
      if (!check.open || check.profit === null) {
        return { success: false, error: 'MT5 could not confirm your profit. Try again in a moment.' }
      }
      if (check.profit <= 0) {
        return { success: false, error: 'Position must be in profit before you can manage it.' }
      }
      if (!isLockActive(trade.id)) return { success: false, error: 'This trade is no longer locked.' }

      // Run async — don't await here so IPC returns immediately
      started = true
      runManagementWindow(trade, action)
        .catch(console.error)
        .finally(() => { managementActive = false })
      return { success: true }
    } finally {
      if (!started) managementActive = false
    }
  })

  // Trades
  ipcMain.handle(IPC.TRADE_SAVE,       (_e, t: Trade)                     => { saveTrade(t); return { success: true } })
  ipcMain.handle(IPC.TRADE_GET_ACTIVE, ()                                  => getActiveTrade())
  ipcMain.handle(IPC.TRADE_GET_ALL,    ()                                  => getAllTrades())
  ipcMain.handle(IPC.TRADE_UPDATE,     (_e, id: string, p: Partial<Trade>) => {
    // Only releasing the lock may finish a trade that is locked
    if (p.status && isLockActive(id)) return { success: false }
    updateTrade(id, p)
    return { success: true }
  })

  // Journal
  ipcMain.handle(IPC.JOURNAL_SAVE,    (_e, e: JournalEntry) => {
    saveJournal(e)
    getMainWindow()?.webContents.send(IPC.JOURNAL_SAVED)
    return { success: true }
  })
  ipcMain.handle(IPC.JOURNAL_OPEN,    (_e, tradeId: string) => { createJournalWindow(tradeId, null, null); return { success: true } })
  ipcMain.handle(IPC.JOURNAL_GET_ALL, ()                    => getAllJournal())
  ipcMain.handle(IPC.JOURNAL_DELETE,  (_e, ids: string[])   => { deleteJournalEntries(ids); return { success: true } })

  // Settings
  ipcMain.handle(IPC.SETTINGS_GET, ()                            => getSettings())
  ipcMain.handle(IPC.SETTINGS_SET, (_e, p: Partial<AppSettings>) => {
    const patch = { ...p }
    let message: string | undefined
    if (getLockState().isLocked) {
      const current = getSettings()
      const held = LOCK_SETTINGS.filter(key => key in patch && patch[key] !== current[key])
      if (held.length) message = 'Lock settings stay as they are until the current lock ends.'
      for (const key of held) delete patch[key]
    }
    setSettings(patch)
    if (p.theme) {
      getMainWindow()?.webContents.send(IPC.THEME_CHANGED, p.theme)
      broadcastToOverlays(IPC.THEME_CHANGED, p.theme)
    }
    return { success: true, message }
  })

  // MT5 bridge
  ipcMain.handle(IPC.MT5_FETCH_POSITIONS, () => isE2ETest
    ? [{
        ticket: 90001,
        symbol: 'EURUSD',
        direction: 'BUY',
        entryPrice: 1.1,
        stopLoss: 1.09,
        takeProfit: 1.12,
        lotSize: 0.1,
        profit: 5,
        currentPrice: 1.105,
        pointSize: 0.00001,
        mt5InstancePath: 'C:\\TestBroker\\terminal64.exe',
        assetClass: 'forex',
      } satisfies Mt5Position]
    : process.platform === 'darwin'
      ? { error: 'MT5 import and locking need Windows. They are not available on macOS.' }
      : runBridgeForRunningInstances(['positions']))
  ipcMain.handle(IPC.MT5_FETCH_TICK,      (_e, symbol: string) => runBridge(['tick', symbol]))
  ipcMain.handle(IPC.MT5_POLL_START,      ()                   => { startPoller(); return { success: true } })
  ipcMain.handle(IPC.MT5_POLL_STOP,       ()                   => { stopPoller();  return { success: true } })

  // Process
  ipcMain.handle(IPC.PROCESS_SUSPEND, async () => {
    stopMt5Blocker()
    const instances = await listMt5Instances()
    const result = await killMt5(instances[0]?.executablePath)
    if (!result.success) clearMt5LockTarget()
    return result
  })
  ipcMain.handle(IPC.PROCESS_RESUME, async () => {
    const result = await launchMt5()
    clearMt5LockTarget()
    return result
  })
  ipcMain.handle(IPC.PROCESS_STATUS,  () => isMt5Running())

  // Kill / launch any app by name or path
  ipcMain.handle(IPC.APP_KILL, async (_e, processName: string) => {
    const { exec } = await import('child_process')
    const { promisify } = await import('util')
    const execA = promisify(exec)
    try {
      if (process.platform === 'win32') {
        await execA(`taskkill /F /IM "${processName}"`)
      } else {
        await execA(`pkill -x "${processName.replace(/\.exe$/i, '')}"`)
      }
      return { success: true }
    } catch (e) {
      return { success: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC.APP_LAUNCH, async (_e, appPath: string) => {
    try {
      const { spawn } = await import('child_process')
      spawn(appPath, [], { detached: true, stdio: 'ignore' }).unref()
      return { success: true }
    } catch (e) {
      return { success: false, error: String(e) }
    }
  })

  // Widget show/hide
  ipcMain.handle(IPC.WIDGET_SHOW, () => { showWidgetWindow(); return { success: true } })
  ipcMain.handle(IPC.WIDGET_HIDE, () => { hideWidgetWindow(); return { success: true } })
  ipcMain.handle(IPC.WIDGET_RESIZE, (_e, height: number) => ({
    success: resizeWidgetWindow(height),
  }))
  ipcMain.handle(IPC.DETECTION_CLOSE, () => {
    closeDetectionWindow()
    return { success: true }
  })

  // Quit
  ipcMain.handle('app:quit', () => app.quit())

  if (!isE2ETest) resumed = resumeLock().catch(error => console.error('Could not resume the lock:', error))
  startPoller()
}
