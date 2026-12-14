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

export interface Mt5Position {
  ticket: number
  symbol: string
  direction: Direction
  entryPrice: number
  stopLoss: number
  takeProfit: number
  lotSize: number
  profit: number
  currentPrice: number | null
  assetClass: AssetClass
}

export interface Mt5Tick {
  bid: number
  ask: number
  profit: number | null
}

export const IPC = {
  LOCK_START:   'lock:start',
  LOCK_RELEASE: 'lock:release',
  LOCK_STATUS:  'lock:status',

  TRADE_SAVE:       'trade:save',
  TRADE_GET_ACTIVE: 'trade:get-active',
  TRADE_GET_ALL:    'trade:get-all',
  TRADE_UPDATE:     'trade:update',

  JOURNAL_SAVE:    'journal:save',
  JOURNAL_GET_ALL: 'journal:get-all',
  JOURNAL_DELETE:  'journal:delete',   // array of trade IDs to delete

  SETTINGS_GET: 'settings:get',
  SETTINGS_SET: 'settings:set',

  MT5_FETCH_POSITIONS: 'mt5:fetch-positions',
  MT5_FETCH_TICK:      'mt5:fetch-tick',       // live price poll from overlay
  MT5_POLL_START:      'mt5:poll-start',       // start background auto-detect
  MT5_POLL_STOP:       'mt5:poll-stop',        // stop background auto-detect

  PROCESS_SUSPEND: 'process:suspend',
  PROCESS_RESUME:  'process:resume',
  PROCESS_STATUS:  'process:status',

  // main → renderer push events
  NEW_POSITION_DETECTED: 'mt5:new-position',  // pushed when poller finds a new trade
} as const
