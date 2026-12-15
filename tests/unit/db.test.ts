import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { appMock } = vi.hoisted(() => ({
  appMock: { getPath: vi.fn<(name: string) => string>() },
}))

vi.mock('electron', () => ({ app: appMock }))

const sampleTrade = {
  id: 'trade-1',
  symbol: 'EURUSD',
  assetClass: 'forex' as const,
  direction: 'BUY' as const,
  entryPrice: 1.1,
  stopLoss: 1.09,
  takeProfit: 1.12,
  lotSize: 0.1,
  notes: '',
  priceAlertMode: 'none' as const,
  status: 'active' as const,
  createdAt: 1,
  lockedAt: 1,
  unlockScheduledAt: null,
  unlockedAt: null,
  unlockReason: null,
  unlockNote: null,
  brokeDisc: false,
}

describe('persistent app data', () => {
  let userDataPath: string
  let database: typeof import('../../electron/db')

  beforeEach(async () => {
    userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'trade-helper-db-test-'))
    appMock.getPath.mockReturnValue(userDataPath)
    vi.resetModules()
    database = await import('../../electron/db')
  })

  afterEach(() => {
    fs.rmSync(userDataPath, { recursive: true, force: true })
    vi.clearAllMocks()
  })

  it('provides defaults including trade-instance scope for a new profile', () => {
    const settings = database.getSettings()

    expect(database.getAllTrades()).toEqual([])
    expect(database.getAllJournal()).toEqual([])
    expect(settings.mt5LockScope).toBe('trade-instance')
    expect(settings.mt5ProcessName).toBeTruthy()
  })

  it('fills defaults when loading settings saved before the lock-scope option existed', () => {
    fs.writeFileSync(
      path.join(userDataPath, 'trade-helper.json'),
      JSON.stringify({ trades: [], journal: [], settings: { theme: 'light' } }),
    )

    const settings = database.getSettings()
    expect(settings.theme).toBe('light')
    expect(settings.mt5LockScope).toBe('trade-instance')
    expect(settings.managementCountdownSeconds).toBeGreaterThan(0)
  })

  it('saves and updates trades while preserving fields omitted from a partial update', () => {
    database.saveTrade(sampleTrade)
    database.updateTrade(sampleTrade.id, { status: 'completed', unlockedAt: 2 })

    expect(database.getActiveTrade()).toBeNull()
    expect(database.getAllTrades()).toEqual([
      { ...sampleTrade, status: 'completed', unlockedAt: 2 },
    ])
  })

  it('saves journal entries and deletes them together with their trades', () => {
    database.saveTrade(sampleTrade)
    const journal = {
      id: 'journal-1',
      tradeId: sampleTrade.id,
      outcome: 'win' as const,
      pnl: 25,
      reflection: 'Followed the plan',
      createdAt: 2,
    }
    database.saveJournal(journal)
    database.deleteJournalEntries([sampleTrade.id])

    expect(database.getAllTrades()).toEqual([])
    expect(database.getAllJournal()).toEqual([])
  })

  it('merges settings updates without dropping other current values', () => {
    database.setSettings({ theme: 'light' })
    database.setSettings({ mt5LockScope: 'all-instances' })

    expect(database.getSettings()).toMatchObject({
      theme: 'light',
      mt5LockScope: 'all-instances',
    })
    expect(database.getSettings().managementCountdownSeconds).toBeGreaterThan(0)
  })
})
