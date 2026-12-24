import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from './types'
import type { PriceAlertEvent } from './types'

contextBridge.exposeInMainWorld('api', {
  lockStart:        (tradeId: string, scheduledUnlockAt: number | null) => ipcRenderer.invoke(IPC.LOCK_START, tradeId, scheduledUnlockAt),
  lockRelease:      (tradeId: string, reason: string, note: string, brokeDisc: boolean) => ipcRenderer.invoke(IPC.LOCK_RELEASE, tradeId, reason, note, brokeDisc),
  lockStatus:       ()                                                   => ipcRenderer.invoke(IPC.LOCK_STATUS),
  managementStart:  (action: string) => ipcRenderer.invoke(IPC.MANAGEMENT_START, action),

  saveTrade:      (trade: unknown)             => ipcRenderer.invoke(IPC.TRADE_SAVE, trade),
  getActiveTrade: ()                           => ipcRenderer.invoke(IPC.TRADE_GET_ACTIVE),
  getAllTrades:    ()                           => ipcRenderer.invoke(IPC.TRADE_GET_ALL),
  updateTrade:    (id: string, patch: unknown) => ipcRenderer.invoke(IPC.TRADE_UPDATE, id, patch),

  saveJournal:   (entry: unknown) => ipcRenderer.invoke(IPC.JOURNAL_SAVE, entry),
  getAllJournal:  ()               => ipcRenderer.invoke(IPC.JOURNAL_GET_ALL),
  deleteJournal:  (ids: string[]) => ipcRenderer.invoke(IPC.JOURNAL_DELETE, ids),

  openJournal:   (tradeId: string) => ipcRenderer.invoke(IPC.JOURNAL_OPEN, tradeId),
  onJournalSaved: (cb: () => void) => {
    const listener = () => cb()
    ipcRenderer.on(IPC.JOURNAL_SAVED, listener)
    return () => ipcRenderer.removeListener(IPC.JOURNAL_SAVED, listener)
  },

  getSettings: ()           => ipcRenderer.invoke(IPC.SETTINGS_GET),
  setSettings: (s: unknown) => ipcRenderer.invoke(IPC.SETTINGS_SET, s),

  mt5FetchPositions: ()                   => ipcRenderer.invoke(IPC.MT5_FETCH_POSITIONS),
  mt5FetchTick:      (symbol: string)     => ipcRenderer.invoke(IPC.MT5_FETCH_TICK, symbol),
  mt5PollStart:      ()                   => ipcRenderer.invoke(IPC.MT5_POLL_START),
  mt5PollStop:       ()                   => ipcRenderer.invoke(IPC.MT5_POLL_STOP),

  appKill:   (processName: string) => ipcRenderer.invoke(IPC.APP_KILL, processName),
  appLaunch: (appPath: string)     => ipcRenderer.invoke(IPC.APP_LAUNCH, appPath),
  resumeMt5:  () => ipcRenderer.invoke(IPC.PROCESS_RESUME),
  mt5Status:  () => ipcRenderer.invoke(IPC.PROCESS_STATUS),

  widgetShow: () => ipcRenderer.invoke(IPC.WIDGET_SHOW),
  widgetHide: () => ipcRenderer.invoke(IPC.WIDGET_HIDE),
  widgetResize: (height: number) => ipcRenderer.invoke(IPC.WIDGET_RESIZE, height),
  detectionClose: () => ipcRenderer.invoke(IPC.DETECTION_CLOSE),

  quit: () => ipcRenderer.invoke('app:quit'),

  // main → renderer events
  onLockReleased: (cb: () => void) => {
    ipcRenderer.on('lock:released', cb)
    return () => ipcRenderer.removeListener('lock:released', cb)
  },
  onCountdownTick: (cb: (s: number) => void) => {
    ipcRenderer.on('lock:countdown-tick', (_e, s) => cb(s))
    return () => ipcRenderer.removeAllListeners('lock:countdown-tick')
  },
  onManagementTick: (cb: (s: number) => void) => {
    ipcRenderer.on('management:tick', (_e, s) => cb(s))
    return () => ipcRenderer.removeAllListeners('management:tick')
  },
  onNewPosition: (cb: (pos: unknown) => void) => {
    ipcRenderer.on(IPC.NEW_POSITION_DETECTED, (_e, pos) => cb(pos))
    return () => ipcRenderer.removeAllListeners(IPC.NEW_POSITION_DETECTED)
  },
  onThemeChange: (cb: (theme: 'system' | 'dark' | 'light') => void) => {
    const listener = (_e: Electron.IpcRendererEvent, theme: 'system' | 'dark' | 'light') => cb(theme)
    ipcRenderer.on(IPC.THEME_CHANGED, listener)
    return () => ipcRenderer.removeListener(IPC.THEME_CHANGED, listener)
  },
  onPriceUpdate: (cb: (data: { price: number }) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, data: { price: number }) => cb(data)
    ipcRenderer.on(IPC.PRICE_UPDATE, listener)
    return () => ipcRenderer.removeListener(IPC.PRICE_UPDATE, listener)
  },
  onPriceFeedError: (cb: (message: string) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, message: string) => cb(message)
    ipcRenderer.on(IPC.PRICE_FEED_ERROR, listener)
    return () => ipcRenderer.removeListener(IPC.PRICE_FEED_ERROR, listener)
  },
  onPriceAlert: (cb: (event: PriceAlertEvent) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, event: PriceAlertEvent) => cb(event)
    ipcRenderer.on(IPC.PRICE_ALERT, listener)
    return () => ipcRenderer.removeListener(IPC.PRICE_ALERT, listener)
  },
})
