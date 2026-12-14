import { ipcMain, BrowserWindow, app, Notification } from 'electron'
import path from 'path'
import { execFile } from 'child_process'
import { IPC } from './types'
import type { Trade, JournalEntry, AppSettings, Mt5Position, Mt5CloseResult, UnlockReason } from './types'
import {
  saveTrade, getActiveTrade, getAllTrades, updateTrade,
  saveJournal, getAllJournal, deleteJournalEntries,
  getSettings, setSettings,
} from './db'
import { activateLock, releaseLock, getLockState, runUnlockCountdown } from './lockManager'
import { isMt5Running, suspendMt5, resumeMt5 } from './processManager'
import { getMainWindow, getOverlayWindow } from './main'

// ── Python bridge ─────────────────────────────────────────────────────────────

function runBridge(args: string[]): Promise<unknown> {
  const { pythonPath } = getSettings()
  const scriptPath = app.isPackaged
    ? path.join(process.resourcesPath, 'scripts', 'mt5_bridge.py')
    : path.join(__dirname, '../../scripts/mt5_bridge.py')

  return new Promise((resolve) => {
    execFile(pythonPath, [scriptPath, ...args], { timeout: 10000 }, (err, stdout, stderr) => {
      if (err) { resolve({ error: stderr || err.message }); return }
      try { resolve(JSON.parse(stdout.trim())) }
      catch { resolve({ error: `Could not parse MT5 response: ${stdout}` }) }
    })
  })
}

// ── Background poller ─────────────────────────────────────────────────────────

let pollTimer: ReturnType<typeof setInterval> | null = null
let knownTickets = new Set<number>()
let initialScanDone = false

function startPoller() {
  if (pollTimer) return
  knownTickets.clear()
  initialScanDone = false

  pollTimer = setInterval(async () => {
    const lockState = getLockState()

    // ── While locked: check if the locked position closed in MT5 ──────────────
    if (lockState.isLocked && lockState.tradeId) {
      const trade = getActiveTrade()
      if (!trade) return

      // We need the ticket — stored when we locked, or we look it up by symbol
      // For simplicity: poll all positions and check if our symbol/ticket is gone
      const positions = await runBridge(['poll']) as Mt5Position[] | { error: string }
      if ('error' in positions) return

      // Check if the active trade's symbol is still open
      const stillOpen = positions.some(p =>
        p.symbol === trade.symbol &&
        Math.abs(p.entryPrice - trade.entryPrice) < 0.001
      )

      if (!stillOpen) {
        // Position closed — determine reason via check_closed
        // We need the ticket. Since we don't store it, use the history approach
        const closeResult = await runBridge([
          'check_closed',
          '0',  // ticket 0 → bridge will scan history by symbol instead
          String(trade.entryPrice),
          String(trade.stopLoss),
          String(trade.takeProfit),
          trade.direction,
          trade.symbol,
        ]) as Mt5CloseResult | { error: string }

        if ('error' in closeResult) return

        const reason: UnlockReason = closeResult.reason === 'tp_hit' ? 'tp_hit'
          : closeResult.reason === 'sl_hit' ? 'sl_hit'
          : 'manual_close'

        // Auto-release lock
        await releaseLock(trade.id, reason, `Auto-detected: ${reason.replace('_', ' ')}`, false)

        // Notify overlay and main window
        const overlay = getOverlayWindow()
        if (overlay) overlay.webContents.send(IPC.POSITION_AUTO_CLOSED, { reason, profit: closeResult.profit })

        const main = getMainWindow()
        if (main) main.webContents.send(IPC.POSITION_AUTO_CLOSED, { reason, profit: closeResult.profit })
      }
      return
    }

    // ── Not locked: check for new positions ───────────────────────────────────
    const result = await runBridge(['poll']) as Mt5Position[] | { error: string }
    if ('error' in result) return

    const currentTickets = new Set(result.map(p => p.ticket))

    if (!initialScanDone) {
      for (const p of result) knownTickets.add(p.ticket)
      initialScanDone = true
      for (const t of knownTickets) { if (!currentTickets.has(t)) knownTickets.delete(t) }
      return
    }

    for (const pos of result) {
      if (!knownTickets.has(pos.ticket)) {
        knownTickets.add(pos.ticket)
        notifyNewPosition(pos)
      }
    }

    for (const t of knownTickets) { if (!currentTickets.has(t)) knownTickets.delete(t) }
  }, 5000)
}

function notifyNewPosition(pos: Mt5Position) {
  const main = getMainWindow()
  if (main) {
    main.show()
    main.focus()
    main.webContents.send(IPC.NEW_POSITION_DETECTED, pos)
  } else if (Notification.isSupported()) {
    const n = new Notification({
      title: `New position: ${pos.symbol} ${pos.direction}`,
      body: `@ ${pos.entryPrice} — click to lock it`,
    })
    n.on('click', () => { getMainWindow()?.show(); getMainWindow()?.focus() })
    n.show()
  }
}

function stopPoller() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
  knownTickets.clear()
  initialScanDone = false
}

// ── Management countdown ──────────────────────────────────────────────────────
// Resumes MT5 briefly for the trader to adjust, then re-suspends

async function runManagementWindow(seconds: number): Promise<void> {
  await resumeMt5()
  const overlay = getOverlayWindow()

  return new Promise((resolve) => {
    let remaining = seconds
    const interval = setInterval(async () => {
      remaining--
      overlay?.webContents.send('management:tick', remaining)
      if (remaining <= 0) {
        clearInterval(interval)
        await suspendMt5()
        resolve()
      }
    }, 1000)
  })
}

// ── IPC handlers ──────────────────────────────────────────────────────────────

export function setupIpcHandlers() {

  ipcMain.handle(IPC.LOCK_START, async (_e, tradeId: string, scheduledUnlockAt: number | null) =>
    activateLock(tradeId, scheduledUnlockAt))

  ipcMain.handle(IPC.LOCK_RELEASE, async (e, tradeId: string, reason: string, note: string) => {
    const { unlockCountdownSeconds } = getSettings()
    const win = BrowserWindow.fromWebContents(e.sender)!
    await runUnlockCountdown(unlockCountdownSeconds, win)
    return releaseLock(tradeId, reason as UnlockReason, note, false)
  })

  ipcMain.handle(IPC.LOCK_STATUS, () => getLockState())

  // Management — brief resume window, then re-suspend
  ipcMain.handle(IPC.MANAGEMENT_START, async () => {
    const { managementCountdownSeconds } = getSettings()
    await runManagementWindow(managementCountdownSeconds)
    return { success: true }
  })

  // Trades
  ipcMain.handle(IPC.TRADE_SAVE,       (_e, t: Trade)                    => { saveTrade(t); return { success: true } })
  ipcMain.handle(IPC.TRADE_GET_ACTIVE, ()                                 => getActiveTrade())
  ipcMain.handle(IPC.TRADE_GET_ALL,    ()                                 => getAllTrades())
  ipcMain.handle(IPC.TRADE_UPDATE,     (_e, id: string, p: Partial<Trade>) => { updateTrade(id, p); return { success: true } })

  // Journal
  ipcMain.handle(IPC.JOURNAL_SAVE,    (_e, e: JournalEntry) => { saveJournal(e); return { success: true } })
  ipcMain.handle(IPC.JOURNAL_GET_ALL, ()                    => getAllJournal())
  ipcMain.handle(IPC.JOURNAL_DELETE,  (_e, ids: string[])   => { deleteJournalEntries(ids); return { success: true } })

  // Settings
  ipcMain.handle(IPC.SETTINGS_GET, ()                             => getSettings())
  ipcMain.handle(IPC.SETTINGS_SET, (_e, p: Partial<AppSettings>)  => { setSettings(p); return { success: true } })

  // MT5 bridge
  ipcMain.handle(IPC.MT5_FETCH_POSITIONS, ()                   => runBridge(['positions']))
  ipcMain.handle(IPC.MT5_FETCH_TICK,      (_e, symbol: string) => runBridge(['tick', symbol]))
  ipcMain.handle(IPC.MT5_POLL_START,      ()                   => { startPoller(); return { success: true } })
  ipcMain.handle(IPC.MT5_POLL_STOP,       ()                   => { stopPoller();  return { success: true } })

  // Process
  ipcMain.handle(IPC.PROCESS_SUSPEND, () => suspendMt5())
  ipcMain.handle(IPC.PROCESS_RESUME,  () => resumeMt5())
  ipcMain.handle(IPC.PROCESS_STATUS,  () => isMt5Running())

  // Quit
  ipcMain.handle('app:quit', () => { app.quit() })

  startPoller()
}
