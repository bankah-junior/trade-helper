import fs from 'fs'
import path from 'path'
import { app } from 'electron'
import type { Trade, JournalEntry, AppSettings } from './types'
import { DEFAULT_PRICE_SYMBOL_MAPPINGS } from './priceAlert'

const DEFAULTS: AppSettings = {
  unlockCountdownSeconds: 60,
  managementCountdownSeconds: 30,
  mt5ProcessName: process.platform === 'win32' ? 'terminal64.exe' : 'terminal',
  theme: 'system',
  motivationalQuotes: true,
  pythonPath: 'python',
  blockedApps: [],
  lockStyle: 'widget',
  showWidget: true,
  priceSymbolMappings: DEFAULT_PRICE_SYMBOL_MAPPINGS,
  mt5LockScope: 'trade-instance',
}

interface DbData {
  trades: Trade[]
  journal: JournalEntry[]
  settings: AppSettings
}

function dbPath(): string {
  return path.join(app.getPath('userData'), 'trade-helper.json')
}

function read(): DbData {
  const p = dbPath()
  if (!fs.existsSync(p)) {
    return { trades: [], journal: [], settings: { ...DEFAULTS } }
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf-8')) as Partial<DbData>
    return {
      trades: parsed.trades ?? [],
      journal: parsed.journal ?? [],
      settings: { ...DEFAULTS, ...(parsed.settings ?? {}) },
    }
  } catch {
    return { trades: [], journal: [], settings: { ...DEFAULTS } }
  }
}

function write(data: DbData): void {
  fs.writeFileSync(dbPath(), JSON.stringify(data, null, 2), 'utf-8')
}

export function saveTrade(trade: Trade): void {
  const db = read()
  const idx = db.trades.findIndex(t => t.id === trade.id)
  if (idx >= 0) db.trades[idx] = trade
  else db.trades.unshift(trade)
  write(db)
}

export function getActiveTrade(): Trade | null {
  return read().trades.find(t => t.status === 'active') ?? null
}

export function getAllTrades(): Trade[] {
  return read().trades
}

export function updateTrade(id: string, patch: Partial<Trade>): void {
  const db = read()
  const idx = db.trades.findIndex(t => t.id === id)
  if (idx >= 0) db.trades[idx] = { ...db.trades[idx], ...patch }
  write(db)
}

export function saveJournal(entry: JournalEntry): void {
  const db = read()
  const idx = db.journal.findIndex(j => j.id === entry.id)
  if (idx >= 0) db.journal[idx] = entry
  else db.journal.unshift(entry)
  write(db)
}

export function deleteJournalEntries(tradeIds: string[]): void {
  const db = read()
  const idSet = new Set(tradeIds)
  db.trades  = db.trades.filter(t => !idSet.has(t.id))
  db.journal = db.journal.filter(j => !idSet.has(j.tradeId))
  write(db)
}

export function getAllJournal(): JournalEntry[] {
  return read().journal
}

export function getSettings(): AppSettings {
  return read().settings
}

export function setSettings(patch: Partial<AppSettings>): void {
  const db = read()
  db.settings = { ...db.settings, ...patch }
  write(db)
}
