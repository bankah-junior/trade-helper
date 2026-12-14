import { ipcMain, BrowserWindow } from 'electron'
import { IPC } from '../shared/types'
import type { Trade, JournalEntry, AppSettings, UnlockReason } from '../shared/types'
import {
  saveTrade,
  getActiveTrade,
  getAllTrades,
  updateTrade,
  saveJournal,
  getAllJournal,
  getSettings,
  setSettings,
} from './db'
import { activateLock, releaseLock, getLockState, runUnlockCountdown } from './lockManager'
import { killMt5, launchMt5, isMt5Running } from './processManager'

export function setupIpcHandlers() {
  // ── Lock ──────────────────────────────────────────────────────────────────

  ipcMain.handle(IPC.LOCK_START, async (_e, tradeId: string, scheduledUnlockAt: number | null) => {
    return activateLock(tradeId, scheduledUnlockAt)
  })

  ipcMain.handle(IPC.LOCK_RELEASE, async (e, tradeId: string, reason: string, note: string) => {
    const { unlockCountdownSeconds } = getSettings()
    const win = BrowserWindow.fromWebContents(e.sender)!

    // Run friction countdown first
    await runUnlockCountdown(unlockCountdownSeconds, win)

    const brokeDisc = reason === 'manual_discipline_break'
    return releaseLock(tradeId, reason as UnlockReason, note, brokeDisc)
  })

  ipcMain.handle(IPC.LOCK_STATUS, () => getLockState())

  // ── Trades ────────────────────────────────────────────────────────────────

  ipcMain.handle(IPC.TRADE_SAVE, (_e, trade: Trade) => {
    saveTrade(trade)
    return { success: true }
  })

  ipcMain.handle(IPC.TRADE_GET_ACTIVE, () => getActiveTrade())

  ipcMain.handle(IPC.TRADE_GET_ALL, () => getAllTrades())

  ipcMain.handle(IPC.TRADE_UPDATE, (_e, id: string, patch: Partial<Trade>) => {
    updateTrade(id, patch)
    return { success: true }
  })

  // ── Journal ───────────────────────────────────────────────────────────────

  ipcMain.handle(IPC.JOURNAL_SAVE, (_e, entry: JournalEntry) => {
    saveJournal(entry)
    return { success: true }
  })

  ipcMain.handle(IPC.JOURNAL_GET_ALL, () => getAllJournal())

  // ── Settings ──────────────────────────────────────────────────────────────

  ipcMain.handle(IPC.SETTINGS_GET, () => getSettings())

  ipcMain.handle(IPC.SETTINGS_SET, (_e, patch: Partial<AppSettings>) => {
    setSettings(patch)
    return { success: true }
  })

  // ── Process ───────────────────────────────────────────────────────────────

  ipcMain.handle(IPC.PROCESS_KILL, () => killMt5())

  ipcMain.handle(IPC.PROCESS_LAUNCH, () => launchMt5())

  ipcMain.handle(IPC.PROCESS_STATUS, () => isMt5Running())
}
