import { ipcMain, BrowserWindow, app } from 'electron'
import path from 'path'
import { execFile } from 'child_process'
import { IPC } from './types'
import type { Trade, JournalEntry, AppSettings } from './types'
import {
  saveTrade, getActiveTrade, getAllTrades, updateTrade,
  saveJournal, getAllJournal, getSettings, setSettings,
} from './db'
import { activateLock, releaseLock, getLockState, runUnlockCountdown } from './lockManager'
import { isMt5Running, suspendMt5, resumeMt5 } from './processManager'

export function setupIpcHandlers() {

  // ── Lock ────────────────────────────────────────────────────────────────────

  ipcMain.handle(IPC.LOCK_START, async (_e, tradeId: string, scheduledUnlockAt: number | null) => {
    return activateLock(tradeId, scheduledUnlockAt)
  })

  ipcMain.handle(IPC.LOCK_RELEASE, async (e, tradeId: string, reason: string, note: string) => {
    const { unlockCountdownSeconds } = getSettings()
    const win = BrowserWindow.fromWebContents(e.sender)!
    await runUnlockCountdown(unlockCountdownSeconds, win)
    const brokeDisc = reason === 'manual_discipline_break'
    return releaseLock(tradeId, reason as 'tp_hit' | 'sl_hit' | 'manual_discipline_break' | 'manual_planned' | 'auto_timer', note, brokeDisc)
  })

  ipcMain.handle(IPC.LOCK_STATUS, () => getLockState())

  // ── Trades ──────────────────────────────────────────────────────────────────

  ipcMain.handle(IPC.TRADE_SAVE, (_e, trade: Trade) => { saveTrade(trade); return { success: true } })
  ipcMain.handle(IPC.TRADE_GET_ACTIVE, () => getActiveTrade())
  ipcMain.handle(IPC.TRADE_GET_ALL, () => getAllTrades())
  ipcMain.handle(IPC.TRADE_UPDATE, (_e, id: string, patch: Partial<Trade>) => {
    updateTrade(id, patch); return { success: true }
  })

  // ── Journal ─────────────────────────────────────────────────────────────────

  ipcMain.handle(IPC.JOURNAL_SAVE, (_e, entry: JournalEntry) => { saveJournal(entry); return { success: true } })
  ipcMain.handle(IPC.JOURNAL_GET_ALL, () => getAllJournal())

  // ── Settings ─────────────────────────────────────────────────────────────────

  ipcMain.handle(IPC.SETTINGS_GET, () => getSettings())
  ipcMain.handle(IPC.SETTINGS_SET, (_e, patch: Partial<AppSettings>) => {
    setSettings(patch); return { success: true }
  })

  // ── MT5 Python bridge ────────────────────────────────────────────────────────

  ipcMain.handle(IPC.MT5_FETCH_POSITIONS, async () => {
    const { pythonPath } = getSettings()

    // Resolve bridge script — works in dev (relative to repo root) and packaged (extraResources)
    const scriptPath = app.isPackaged
      ? path.join(process.resourcesPath, 'scripts', 'mt5_bridge.py')
      : path.join(__dirname, '../../scripts/mt5_bridge.py')

    return new Promise((resolve) => {
      execFile(pythonPath, [scriptPath], { timeout: 10000 }, (err, stdout, stderr) => {
        if (err) {
          resolve({ error: stderr || err.message })
          return
        }
        try {
          resolve(JSON.parse(stdout.trim()))
        } catch {
          resolve({ error: `Could not parse MT5 response: ${stdout}` })
        }
      })
    })
  })

  // ── Process suspend / resume ─────────────────────────────────────────────────

  ipcMain.handle(IPC.PROCESS_SUSPEND, () => suspendMt5())
  ipcMain.handle(IPC.PROCESS_RESUME, () => resumeMt5())
  ipcMain.handle(IPC.PROCESS_STATUS, () => isMt5Running())
}
