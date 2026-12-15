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
import { activateLock, releaseLock, getLockState, runUnlockCountdown } from './lockManager'
import {
  clearMt5LockTarget, killMt5, launchMt5, isMt5Running, listMt5Instances,
  startMt5Blocker, stopMt5Blocker,
} from './processManager'
import {
  getMainWindow, getOverlayWindow, getWidgetWindow, getTimerWindow,
  createOverlayWindow, destroyOverlayWindow,
  createWidgetWindow, destroyWidgetWindow,
  showWidgetWindow, hideWidgetWindow,
  createTimerWindow, destroyTimerWindow,
  createDetectionWindow, closeDetectionWindow,
  broadcastToOverlays,
  resizeWidgetWindow,
} from './main'

const isE2ETest = !app.isPackaged && process.env.TRADE_HELPER_E2E === '1'

// ── Python bridge ─────────────────────────────────────────────────────────────

function runBridge(args: string[], terminalPath?: string | null): Promise<unknown> {
  const { pythonPath } = getSettings()
  const scriptPath = app.isPackaged
    ? path.join(process.resourcesPath, 'scripts', 'mt5_bridge.py')
    : path.join(__dirname, '../../scripts/mt5_bridge.py')
  const bridgeArgs = terminalPath ? [...args, '--terminal', terminalPath] : args

  return new Promise((resolve) => {
    execFile(pythonPath, [scriptPath, ...bridgeArgs], { timeout: 10000 }, (err, stdout, stderr) => {
      if (err) { resolve({ error: stderr || err.message }); return }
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
let knownTickets = new Map<string, boolean>()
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

function startPoller() {
  if (isE2ETest) return
  if (pollTimer) return
  knownTickets.clear()
  initialScanDone = false

  pollTimer = setInterval(async () => {
    const lockState = getLockState()

    // ── While locked: watch for auto-close (SL/TP hit) ───────────────────────
    if (lockState.isLocked && lockState.tradeId) {
      // Skip while management window is open (MT5 is intentionally live)
      if (getTimerWindow()) return

      const trade = getActiveTrade()
      if (!trade) return

      ensurePriceStream(trade)

      const positions = await runBridge(['poll'], trade.mt5InstancePath) as Mt5Position[] | { error: string }
      if ('error' in positions) return

      const stillOpen = positions.some(p =>
        p.symbol === trade.symbol &&
        Math.abs(p.entryPrice - trade.entryPrice) < 0.001
      )

      if (!stillOpen) {
        const closeResult = await runBridge([
          'check_closed', '0',
          String(trade.entryPrice), String(trade.stopLoss),
          String(trade.takeProfit), trade.direction, trade.symbol,
        ], trade.mt5InstancePath) as Mt5CloseResult | { error: string }

        if ('error' in closeResult) return

        const reason: UnlockReason =
          closeResult.reason === 'tp_hit' ? 'tp_hit' :
          closeResult.reason === 'sl_hit' ? 'sl_hit' : 'manual_close'

        await releaseLock(trade.id, reason, `Auto-detected: ${reason.replace('_', ' ')}`, false)

        // Notify all overlays and main window
        broadcastToOverlays(IPC.POSITION_AUTO_CLOSED, { reason, profit: closeResult.profit })
        const main = getMainWindow()
        if (main) main.webContents.send(IPC.POSITION_AUTO_CLOSED, { reason, profit: closeResult.profit })
      }
      return
    }

    if (priceStreamSymbol) stopPriceStream()

    // ── Not locked: watch for new positions ───────────────────────────────────
    const result = await runBridgeForRunningInstances(['poll']) as Mt5Position[] | { error: string }
    if ('error' in result) return

    if (!initialScanDone) {
      for (const pos of result) knownTickets.set(`${pos.mt5InstancePath ?? ''}:${pos.ticket}`, pos.stopLoss > 0)
      initialScanDone = true
      return
    }

    for (const pos of result) {
      const ticketKey = `${pos.mt5InstancePath ?? ''}:${pos.ticket}`
      const hadStopLoss = knownTickets.get(ticketKey)
      const hasStopLoss = pos.stopLoss > 0
      if (hadStopLoss === undefined || (!hadStopLoss && hasStopLoss)) {
        notifyNewPosition(pos)
      }
      knownTickets.set(ticketKey, hasStopLoss)
    }

    const currentTickets = new Set(result.map(p => `${p.mt5InstancePath ?? ''}:${p.ticket}`))
    for (const ticketKey of knownTickets.keys()) {
      if (!currentTickets.has(ticketKey)) knownTickets.delete(ticketKey)
    }
  }, 5000)
}

function notifyNewPosition(pos: Mt5Position) {
  createDetectionWindow(pos)
}

function stopPoller() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
  knownTickets.clear()
  initialScanDone = false
}

// ── Management window ─────────────────────────────────────────────────────────

async function runManagementWindow(trade: Trade, action: string): Promise<void> {
  const { managementCountdownSeconds, lockStyle } = getSettings()

  stopMt5Blocker()

  // Hide whichever lock UI is active
  if (lockStyle === 'fullscreen') destroyOverlayWindow()
  else hideWidgetWindow()

  const launch = await launchMt5(trade.mt5InstancePath)
  if (!launch.success) {
    console.error(launch.message)
    startMt5Blocker()
    if (lockStyle === 'fullscreen') createOverlayWindow()
    else showWidgetWindow()
    return
  }
  createTimerWindow(trade.symbol, action)

  await new Promise<void>((resolve) => {
    let remaining = managementCountdownSeconds
    const interval = setInterval(() => {
      remaining--
      getTimerWindow()?.webContents.send('management:tick', remaining)
      if (remaining <= 0) { clearInterval(interval); resolve() }
    }, 1000)
  })

  destroyTimerWindow()
  const kill = await killMt5(trade.mt5InstancePath)
  if (!kill.success) console.error(kill.message)
  startMt5Blocker()

  // Restore lock UI
  if (lockStyle === 'fullscreen') createOverlayWindow()
  else showWidgetWindow()
}

// ── IPC handlers ──────────────────────────────────────────────────────────────

export function setupIpcHandlers() {

  ipcMain.handle(IPC.LOCK_START, async (_e, tradeId: string, scheduledUnlockAt: number | null) => {
    if (isE2ETest) {
      return { success: true, message: 'Test lock simulated; no MT5 process was touched.' }
    }
    const trade = getAllTrades().find(candidate => candidate.id === tradeId)
    return activateLock(tradeId, scheduledUnlockAt, trade?.mt5InstancePath)
  })

  ipcMain.handle(IPC.LOCK_RELEASE, async (_e, tradeId: string, reason: string, note: string) => {
    const { unlockCountdownSeconds } = getSettings()
    // Countdown runs in main process — no window reference needed, fixes the freeze
    await runUnlockCountdown(unlockCountdownSeconds)
    return releaseLock(tradeId, reason as UnlockReason, note, false)
  })

  ipcMain.handle(IPC.LOCK_STATUS, () => getLockState())

  // Management — close overlay, resume MT5, show timer, re-lock when done
  ipcMain.handle(IPC.MANAGEMENT_START, async (_e, action: string) => {
    const trade = getActiveTrade()
    if (!trade) return { success: false, error: 'No active trade' }

    // Profit gate: check current P&L before allowing management
    const tickResult = await runBridge(['tick', trade.symbol], trade.mt5InstancePath) as { bid: number; ask: number; profit: number | null } | { error: string }
    if (!('error' in tickResult) && tickResult.profit !== null && tickResult.profit <= 0) {
      return { success: false, error: 'Position must be in profit before you can manage it.' }
    }

    // Run async — don't await here so IPC returns immediately
    runManagementWindow(trade, action).catch(console.error)
    return { success: true }
  })

  // Trades
  ipcMain.handle(IPC.TRADE_SAVE,       (_e, t: Trade)                     => { saveTrade(t); return { success: true } })
  ipcMain.handle(IPC.TRADE_GET_ACTIVE, ()                                  => getActiveTrade())
  ipcMain.handle(IPC.TRADE_GET_ALL,    ()                                  => getAllTrades())
  ipcMain.handle(IPC.TRADE_UPDATE,     (_e, id: string, p: Partial<Trade>) => { updateTrade(id, p); return { success: true } })

  // Journal
  ipcMain.handle(IPC.JOURNAL_SAVE,    (_e, e: JournalEntry) => { saveJournal(e); return { success: true } })
  ipcMain.handle(IPC.JOURNAL_GET_ALL, ()                    => getAllJournal())
  ipcMain.handle(IPC.JOURNAL_DELETE,  (_e, ids: string[])   => { deleteJournalEntries(ids); return { success: true } })

  // Settings
  ipcMain.handle(IPC.SETTINGS_GET, ()                            => getSettings())
  ipcMain.handle(IPC.SETTINGS_SET, (_e, p: Partial<AppSettings>) => {
    setSettings(p)
    if (p.theme) {
      getMainWindow()?.webContents.send(IPC.THEME_CHANGED, p.theme)
      broadcastToOverlays(IPC.THEME_CHANGED, p.theme)
    }
    return { success: true }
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

  startPoller()
}
