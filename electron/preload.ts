import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from './types'

contextBridge.exposeInMainWorld('api', {
  // Lock
  lockStart: (tradeId: string, scheduledUnlockAt: number | null) =>
    ipcRenderer.invoke(IPC.LOCK_START, tradeId, scheduledUnlockAt),
  lockRelease: (tradeId: string, reason: string, note: string) =>
    ipcRenderer.invoke(IPC.LOCK_RELEASE, tradeId, reason, note),
  lockStatus: () =>
    ipcRenderer.invoke(IPC.LOCK_STATUS),

  // Trades
  saveTrade: (trade: unknown) => ipcRenderer.invoke(IPC.TRADE_SAVE, trade),
  getActiveTrade: () => ipcRenderer.invoke(IPC.TRADE_GET_ACTIVE),
  getAllTrades: () => ipcRenderer.invoke(IPC.TRADE_GET_ALL),
  updateTrade: (id: string, patch: unknown) => ipcRenderer.invoke(IPC.TRADE_UPDATE, id, patch),

  // Journal
  saveJournal: (entry: unknown) => ipcRenderer.invoke(IPC.JOURNAL_SAVE, entry),
  getAllJournal: () => ipcRenderer.invoke(IPC.JOURNAL_GET_ALL),

  // Settings
  getSettings: () => ipcRenderer.invoke(IPC.SETTINGS_GET),
  setSettings: (s: unknown) => ipcRenderer.invoke(IPC.SETTINGS_SET, s),

  // MT5 Python bridge
  mt5FetchPositions: () => ipcRenderer.invoke(IPC.MT5_FETCH_POSITIONS),

  // Process
  suspendMt5: () => ipcRenderer.invoke(IPC.PROCESS_SUSPEND),
  resumeMt5: () => ipcRenderer.invoke(IPC.PROCESS_RESUME),
  mt5Status: () => ipcRenderer.invoke(IPC.PROCESS_STATUS),

  // Events main → renderer
  onLockReleased: (cb: () => void) => {
    ipcRenderer.on('lock:released', cb)
    return () => ipcRenderer.removeListener('lock:released', cb)
  },
  onCountdownTick: (cb: (secondsLeft: number) => void) => {
    ipcRenderer.on('lock:countdown-tick', (_e, s) => cb(s))
    return () => ipcRenderer.removeAllListeners('lock:countdown-tick')
  },
})
