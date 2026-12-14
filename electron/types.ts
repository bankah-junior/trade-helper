export type Direction = 'BUY' | 'SELL'

export type AssetClass = 'commodity' | 'forex' | 'crypto' | 'index' | 'stock'

export type TradeStatus = 'active' | 'completed' | 'cancelled'

export type UnlockReason = 'tp_hit' | 'sl_hit' | 'manual_discipline_break' | 'manual_planned' | 'auto_timer'

export interface Trade {
  id: string
  symbol: string
  assetClass: AssetClass
  direction: Direction
  entryPrice: number
  stopLoss: number
  takeProfit: number
  lotSize: number
  timeframe: string
  notes: string
  status: TradeStatus
  createdAt: number        // unix ms
  lockedAt: number         // unix ms
  unlockScheduledAt: number | null  // unix ms, null = manual only
  unlockedAt: number | null
  unlockReason: UnlockReason | null
  unlockNote: string | null
  brokeDisc: boolean       // true if unlocked early without a planned reason
}

export interface JournalEntry {
  id: string
  tradeId: string
  outcome: 'win' | 'loss' | 'breakeven' | 'unknown'
  pnl: number | null
  reflection: string
  createdAt: number
}

export interface AppSettings {
  unlockCountdownSeconds: number   // default 60
  mt5ProcessName: string           // default 'terminal64.exe' on Windows
  theme: 'dark' | 'light'
  motivationalQuotes: boolean
}

// IPC channel names — single source of truth
export const IPC = {
  // Lock
  LOCK_START: 'lock:start',
  LOCK_RELEASE: 'lock:release',
  LOCK_STATUS: 'lock:status',

  // Trades
  TRADE_SAVE: 'trade:save',
  TRADE_GET_ACTIVE: 'trade:get-active',
  TRADE_GET_ALL: 'trade:get-all',
  TRADE_UPDATE: 'trade:update',

  // Journal
  JOURNAL_SAVE: 'journal:save',
  JOURNAL_GET_ALL: 'journal:get-all',

  // Settings
  SETTINGS_GET: 'settings:get',
  SETTINGS_SET: 'settings:set',

  // Process control
  PROCESS_KILL: 'process:kill',
  PROCESS_LAUNCH: 'process:launch',
  PROCESS_STATUS: 'process:status',
} as const
