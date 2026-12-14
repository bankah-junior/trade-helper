import { ipcMain, BrowserWindow, app } from 'electron'
import path from 'path'
import { execFile } from 'child_process'
import { IPC } from './types'
import type { Trade, JournalEntry, AppSettings, Mt5Position, UnlockReason } from './types'
import {
  saveTrade, getActiveTrade, getAllTrades, updateTrade,
  saveJournal, getAllJournal, getSettings, setSettings,
} from './db'
import { activateLock, releaseLock, getLockState, runUnlockCountdown } from './lockManager'
import { isMt5Running, suspendMt5, resumeMt5 } from './processManager'

// ── Python bridge helper ──────────────────────────────────────────────────────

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

// ── Auto-detection poller ─────────────────────────────────────────────────────

let pollTimer: ReturnType<typeof setInterval> | null = null
let knownTickets = new Set<number>()

function startPoller() {
  if (pollTimer) return
  knownTickets.clear()

  pollTimer = setInterval(async () => {
    // Don't poll while locked
    if (getLockState().isLocked) return

    const result = await runBridge(['poll']) as Mt5Position[] | { error: string }
    if ('error' in result) return

    const wins = BrowserWindow.getAllWindows()
    const mainWin = wins.find(w => !w.isAlwaysOnTop())
    if (!mainWin) return

    for (const pos of result) {
      if (!knownTickets.has(pos.ticket)) {
        knownTickets.add(pos.ticket)
        // Only notify for truly new positions (not on first scan)
        if (knownTickets.size > result.length - 1) {
          mainWin.webContents.send(IPC.NEW_POSITION_DETECTED, pos)
        }
      }
    }

    // Prune closed positions from known set
    const currentTickets = new Set(result.map(p => p.ticket))
    for (const t of knownTickets) {
      if (!currentTickets.has(t)) knownTickets.delete(t)
    }
  }, 5000)
}

function stopPoller() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
  knownTickets.clear()
}

// ── IPC setup ─────────────────────────────────────────────────────────────────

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
  ipcMain.handle(IPC.TRADE_SAVE,       (_e, t: Trade)                 => { saveTrade(t); return { success: true } })
  ipcMain.handle(IPC.TRADE_GET_ACTIVE, ()                              => getActiveTrade())
  ipcMain.handle(IPC.TRADE_GET_ALL,    ()                              => getAllTrades())
  ipcMain.handle(IPC.TRADE_UPDATE,     (_e, id: string, p: Partial<Trade>) => { updateTrade(id, p); return { success: true } })

  // Journal
  ipcMain.handle(IPC.JOURNAL_SAVE,    (_e, e: JournalEntry) => { saveJournal(e); return { success: true } })
  ipcMain.handle(IPC.JOURNAL_GET_ALL, ()                    => getAllJournal())

  // Settings
  ipcMain.handle(IPC.SETTINGS_GET, ()                          => getSettings())
  ipcMain.handle(IPC.SETTINGS_SET, (_e, p: Partial<AppSettings>) => { setSettings(p); return { success: true } })

  // MT5 — fetch all positions (with current price)
  ipcMain.handle(IPC.MT5_FETCH_POSITIONS, () => runBridge(['positions']))

  // MT5 — fetch single tick for live overlay price
  ipcMain.handle(IPC.MT5_FETCH_TICK, (_e, symbol: string) => runBridge(['tick', symbol]))

  // MT5 — auto-detection poller
  ipcMain.handle(IPC.MT5_POLL_START, () => { startPoller(); return { success: true } })
  ipcMain.handle(IPC.MT5_POLL_STOP,  () => { stopPoller();  return { success: true } })

  // Process
  ipcMain.handle(IPC.PROCESS_SUSPEND, () => suspendMt5())
  ipcMain.handle(IPC.PROCESS_RESUME,  () => resumeMt5())
  ipcMain.handle(IPC.PROCESS_STATUS,  () => isMt5Running())

  // Start the poller immediately when app is ready
  startPoller()
}
