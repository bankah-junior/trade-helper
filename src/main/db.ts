/**
 * Dead-simple JSON file store — no native deps, no compilation.
 * Data is written to the Electron userData directory.
 *
 * Schema:
 *   { trades: Trade[], journal: JournalEntry[], settings: AppSettings }
 */

import fs from 'fs'
import path from 'path'
import { app } from 'electron'
import type { Trade, JournalEntry, AppSettings } from '../shared/types'

// ── Default settings ──────────────────────────────────────────────────────────

const DEFAULTS: AppSettings = {
  unlockCountdownSeconds: 60,
  mt5ProcessName: process.platform === 'win32' ? 'terminal64.exe' : 'terminal',
  theme: 'dark',
  motivationalQuotes: true,
}

// ── DB shape ──────────────────────────────────────────────────────────────────

interface DbData {
  trades: Trade[]
  journal: JournalEntry[]
  settings: AppSettings
}

// ── File helpers ──────────────────────────────────────────────────────────────

function dbPath(): string {
  return path.join(app.getPath('userData'), 'trade-helper.json')
}

function read(): DbData {
  const p = dbPath()
  if (!fs.existsSync(p)) {
    return { trades: [], journal: [], settings: { ...DEFAULTS } }
  }
  try {
    const raw = fs.readFileSync(p, 'utf-8')
    const parsed = JSON.parse(raw) as Partial<DbData>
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

// ── Trades ────────────────────────────────────────────────────────────────────

export function saveTrade(trade: Trade): void {
  const db = read()
  const idx = db.trades.findIndex(t => t.id === trade.id)
  if (idx >= 0) db.trades[idx] = trade
  else db.trades.unshift(trade)
  write(db)
}

export function getActiveTrade(): Trade | null {
  const db = read()
  return db.trades.find(t => t.status === 'active') ?? null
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

// ── Journal ───────────────────────────────────────────────────────────────────

export function saveJournal(entry: JournalEntry): void {
  const db = read()
  const idx = db.journal.findIndex(j => j.id === entry.id)
  if (idx >= 0) db.journal[idx] = entry
  else db.journal.unshift(entry)
  write(db)
}

export function getAllJournal(): JournalEntry[] {
  return read().journal
}

// ── Settings ──────────────────────────────────────────────────────────────────

export function getSettings(): AppSettings {
  return read().settings
}

export function setSettings(patch: Partial<AppSettings>): void {
  const db = read()
  db.settings = { ...db.settings, ...patch }
  write(db)
}
