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

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback
}

function withLimits(settings: AppSettings): AppSettings {
  return {
    ...settings,
    unlockCountdownSeconds: clamp(settings.unlockCountdownSeconds, 10, 300, DEFAULTS.unlockCountdownSeconds),
    managementCountdownSeconds: clamp(settings.managementCountdownSeconds, 15, 120, DEFAULTS.managementCountdownSeconds),
  }
}

interface DbData {
  trades: Trade[]
  journal: JournalEntry[]
  settings: AppSettings
}

function dbPath(): string {
  return path.join(app.getPath('userData'), 'trade-helper.json')
}

function backupPath(): string {
  return `${dbPath()}.bak`
}

/** Returns null when the text is not a usable database. */
function parse(text: string): DbData | null {
  let parsed: Partial<DbData> | null
  try { parsed = JSON.parse(text) as Partial<DbData> | null }
  catch { return null }
  if (!parsed || typeof parsed !== 'object') return null
  const { trades = [], journal = [], settings = {} } = parsed
  if (!Array.isArray(trades) || !Array.isArray(journal)) return null
  return { trades, journal, settings: withLimits({ ...DEFAULTS, ...settings }) }
}

// Only a missing file means "new profile". Other read errors (such as a locked
// file) are thrown, so a later save can't replace history that is still there.
function readText(filePath: string): string | null {
  try {
    return fs.readFileSync(filePath, 'utf-8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

function read(): DbData {
  const text = readText(dbPath())
  if (text === null) return { trades: [], journal: [], settings: { ...DEFAULTS } }
  return parse(text) ?? recover()
}

/** Sets a damaged database aside and falls back to the last good copy. */
function recover(): DbData {
  const damagedPath = `${dbPath()}.damaged-${Date.now()}`
  const backupText = readText(backupPath())
  const backup = backupText === null ? null : parse(backupText)
  fs.copyFileSync(dbPath(), damagedPath)
  console.error(`Database was damaged. Kept it as ${damagedPath}; ${backup ? 'restored the last backup' : 'no backup was available'}.`)
  const data = backup ?? { trades: [], journal: [], settings: { ...DEFAULTS } }
  replaceFile(data)
  return data
}

// Write to a temporary file and rename it, so a crash can't leave half a file
function replaceFile(data: DbData): void {
  const tempPath = `${dbPath()}.tmp`
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), { encoding: 'utf-8', flush: true })
  for (let attempt = 1; ; attempt++) {
    try {
      fs.renameSync(tempPath, dbPath())
      return
    } catch (error) {
      // Windows briefly refuses while antivirus or another process has the file open
      const code = (error as NodeJS.ErrnoException).code
      if (attempt >= 5 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
    }
  }
}

// Callers always read() first, so the current file is known to be good here
function write(data: DbData): void {
  if (fs.existsSync(dbPath())) fs.copyFileSync(dbPath(), backupPath())
  replaceFile(data)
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
  // Deleting is permanent, so don't keep the entries in the backup
  fs.copyFileSync(dbPath(), backupPath())
}

export function getAllJournal(): JournalEntry[] {
  return read().journal
}

export function getSettings(): AppSettings {
  return read().settings
}

export function setSettings(patch: Partial<AppSettings>): void {
  const db = read()
  db.settings = withLimits({ ...db.settings, ...patch })
  write(db)
}
