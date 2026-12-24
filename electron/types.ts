// Must be in normalised form (with the "/" before "?"): the main process compares it exactly
export const AUTHOR_URL = 'https://anthonybekoebankah.netlify.app/?persona=trade'

export type Direction      = 'BUY' | 'SELL'
export type AssetClass     = 'commodity' | 'forex' | 'crypto' | 'index' | 'stock'
export type TradeStatus    = 'active' | 'completed' | 'cancelled'
export type UnlockReason   = 'tp_hit' | 'sl_hit' | 'manual_close' | 'auto_timer' | 'management'
export type ManagementAction = 'breakeven' | 'trail_stop' | 'partial_close'
export type PriceAlertMode = 'none' | 'price' | 'points'
export type Mt5LockScope = 'trade-instance' | 'all-instances'

export interface Trade {
  id: string
  ticket?: number | null   // MT5 position ticket; missing on trades saved by older versions
  symbol: string
  assetClass: AssetClass
  direction: Direction
  entryPrice: number
  stopLoss: number
  takeProfit: number
  lotSize: number
  notes: string
  mt5InstancePath?: string | null
  priceAlertMode: PriceAlertMode
  priceAlertValues?: number[]
  priceAlertValue?: number | null
  priceAlertReference?: number | null   // price when the alert was set; decides its direction
  pointSize?: number | null
  priceAlertTriggered?: boolean
  priceAlertTriggeredPrice?: number | null
  priceAlertEvents?: PriceAlertEvent[]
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
  managementCountdownSeconds: number
  mt5ProcessName: string
  theme: 'system' | 'dark' | 'light'
  motivationalQuotes: boolean
  pythonPath: string
  blockedApps: string[]
  lockStyle: 'widget' | 'fullscreen'   // widget = floating panel, fullscreen = overlay
  showWidget: boolean                   // whether the widget is visible (default true)
  priceSymbolMappings: Record<string, string>
  mt5LockScope: Mt5LockScope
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
  pointSize: number | null
  mt5InstancePath?: string | null
  assetClass: AssetClass
}

export interface PriceAlertEvent {
  price: number
  target: number
  mode: Exclude<PriceAlertMode, 'none'>
}

export interface Mt5Tick {
  bid: number
  ask: number
  profit: number | null
}

// Result from the 'check_closed' bridge command
export interface Mt5CloseResult {
  closed: boolean                              // the deal history confirms a full close
  open: boolean                                // the position was found open; neither = unknown
  reason: 'tp_hit' | 'sl_hit' | 'unknown' | null
  profit: number | null                        // realised when closed, floating when open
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
  JOURNAL_DELETE:  'journal:delete',
  JOURNAL_OPEN:    'journal:open',
  JOURNAL_SAVED:   'journal:saved',

  SETTINGS_GET: 'settings:get',
  SETTINGS_SET: 'settings:set',
  THEME_CHANGED: 'settings:theme-changed',
  PRICE_UPDATE: 'price:update',
  PRICE_FEED_ERROR: 'price:feed-error',
  PRICE_ALERT: 'price:alert',

  MT5_FETCH_POSITIONS: 'mt5:fetch-positions',
  MT5_FETCH_TICK:      'mt5:fetch-tick',
  MT5_CHECK_CLOSED:    'mt5:check-closed',   // check if locked position closed in MT5
  MT5_POLL_START:      'mt5:poll-start',
  MT5_POLL_STOP:       'mt5:poll-stop',

  MANAGEMENT_START: 'management:start',  // briefly resume MT5 for position management
  MANAGEMENT_DONE:  'management:done',   // re-suspend after management window

  PROCESS_SUSPEND: 'process:suspend',
  PROCESS_RESUME:  'process:resume',
  PROCESS_STATUS:  'process:status',

  // App blocking — kill/launch other apps while locked
  APP_KILL:   'app:kill',    // kill a process by name
  APP_LAUNCH: 'app:launch',  // launch an app by full path

  // main → renderer push events
  NEW_POSITION_DETECTED: 'mt5:new-position',

  // Widget
  WIDGET_SHOW: 'widget:show',
  WIDGET_HIDE: 'widget:hide',
  WIDGET_RESIZE: 'widget:resize',
  DETECTION_CLOSE: 'detection:close',
} as const
