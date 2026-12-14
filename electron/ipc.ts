import { ipcMain, BrowserWindow, app, Notification } from 'electron'
import path from 'path'
import { execFile } from 'child_process'
import { IPC } from './types'
import type { Trade, JournalEntry, AppSettings, Mt5Position, UnlockReason } from './types'
import {
  saveTrade, getActiveTrade, getAllTrades, updateTrade,
  saveJournal, getAllJournal, deleteJournalEntries,
  getSettings, setSettings,
} from './db'
import { activateLock, releaseLock, getLockState, runUnlockCountdown } from './lockManager'
import { isMt5Running, suspendMt5, resumeMt5 } from './processManager'
import { getMainWindow } from './main'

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
    if (getLockState().isLocked) return

    const result = await runBridge(['poll']) as Mt5Position[] | { error: string }
    if ('error' in result) return

    const currentTickets = new Set(result.map(p => p.ticket))

    if (!initialScanDone) {
      // Seed known tickets on first scan — don't notify for already-open trades
      for (const p of result) knownTickets.add(p.ticket)
      initialScanDone = true
      // Prune closed
      for (const t of knownTickets) { if (!currentTickets.has(t)) knownTickets.delete(t) }
      return
    }

    for (const pos of result) {
      if (!knownTickets.has(pos.ticket)) {
        knownTickets.add(pos.ticket)
        notifyNewPosition(pos)
      }
    }

    // Prune closed positions
    for (const t of knownTickets) { if (!currentTickets.has(t)) knownTickets.delete(t) }
  }, 5000)
}

function notifyNewPosition(pos: Mt5Position) {
  const main = getMainWindow()

  if (main) {
    // Show & focus the window so the toast is visible
    main.show()
    main.focus()
    main.webContents.send(IPC.NEW_POSITION_DETECTED, pos)
  } else {
    // Window doesn't exist — use a native OS notification
    if (Notification.isSupported()) {
      const notif = new Notification({
        title: `New position: ${pos.symbol} ${pos.direction}`,
        body: `@ ${pos.entryPrice} — click to lock it`,
        silent: false,
      })
      notif.on('click', () => {
        if (main) { (main as BrowserWindow).show(); (main as BrowserWindow).focus() }
        notif.close()
      })
      notif.show()
    }
  }
}

function stopPoller() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
  knownTickets.clear()
  initialScanDone = false
}

// ── IPC handlers ──────────────────────────────────────────────────────────────

export function setupIpcHandlers() {

  // Lock
  ipcMain.handle(IPC.LOCK_START, async (_e, tradeId: string, scheduledUnlockAt: number | null) =>
    activateLock(tradeId, scheduledUnlockAt))

  ipcMain.handle(IPC.LOCK_RELEASE, async (e, tradeId: string, reason: string, note: string) => {
    const { unlockCountdownSeconds } = getSettings()
    const win = BrowserWindow.fromWebContents(e.sender)!
    await runUnlockCountdown(unlockCountdownSeconds, win)
    const brokeDisc = reason === 'manual_discipline_break'
    return releaseLock(tradeId, reason as UnlockReason, note, brokeDisc)
  })

  ipcMain.handle(IPC.LOCK_STATUS, () => getLockState())

  // Trades
  ipcMain.handle(IPC.TRADE_SAVE,       (_e, t: Trade)                    => { saveTrade(t); return { success: true } })
  ipcMain.handle(IPC.TRADE_GET_ACTIVE, ()                                 => getActiveTrade())
  ipcMain.handle(IPC.TRADE_GET_ALL,    ()                                 => getAllTrades())
  ipcMain.handle(IPC.TRADE_UPDATE,     (_e, id: string, p: Partial<Trade>) => { updateTrade(id, p); return { success: true } })

  // Journal
  ipcMain.handle(IPC.JOURNAL_SAVE,    (_e, e: JournalEntry)    => { saveJournal(e); return { success: true } })
  ipcMain.handle(IPC.JOURNAL_GET_ALL, ()                        => getAllJournal())
  ipcMain.handle(IPC.JOURNAL_DELETE,  (_e, ids: string[])       => { deleteJournalEntries(ids); return { success: true } })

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

  // Quit — fully exit the app (used by in-app quit button)
  ipcMain.handle('app:quit', () => { app.quit() })

  // Start poller immediately — runs in background regardless of UI
  startPoller()
}
