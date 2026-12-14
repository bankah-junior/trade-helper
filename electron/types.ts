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
  notes: string
  status: TradeStatus
  createdAt: number
  lockedAt: number
  unlockScheduledAt: number | null
  unlockedAt: number | null
  unlockReason: UnlockReason | null
  unlockNote: string | null
  brokeDisc: boolean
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
  unlockCountdownSeconds: number
  mt5ProcessName: string
  theme: 'dark' | 'light'
  motivationalQuotes: boolean
  pythonPath: string
}

// What the Python bridge returns
export interface Mt5Position {
  ticket: number
  symbol: string
  direction: Direction
  entryPrice: number
  stopLoss: number
  takeProfit: number
  lotSize: number
  profit: number
  assetClass: AssetClass
}

export const IPC = {
  LOCK_START: 'lock:start',
  LOCK_RELEASE: 'lock:release',
  LOCK_STATUS: 'lock:status',

  TRADE_SAVE: 'trade:save',
  TRADE_GET_ACTIVE: 'trade:get-active',
  TRADE_GET_ALL: 'trade:get-all',
  TRADE_UPDATE: 'trade:update',

  JOURNAL_SAVE: 'journal:save',
  JOURNAL_GET_ALL: 'journal:get-all',

  SETTINGS_GET: 'settings:get',
  SETTINGS_SET: 'settings:set',

  // MT5 Python bridge
  MT5_FETCH_POSITIONS: 'mt5:fetch-positions',

  // Process suspend/resume (replaces kill/launch)
  PROCESS_SUSPEND: 'process:suspend',
  PROCESS_RESUME: 'process:resume',
  PROCESS_STATUS: 'process:status',
} as const
