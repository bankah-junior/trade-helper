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

  it.each([
    [0, 10], [-5, 10], [9999, 300], [45.4, 45], [Number.NaN, 60], ['60', 60],
  ])('limits the unlock countdown (%s becomes %s)', (saved, expected) => {
    database.setSettings({ unlockCountdownSeconds: saved as number })
    expect(database.getSettings().unlockCountdownSeconds).toBe(expected)
  })

  it('applies limits to settings saved by older versions', () => {
    fs.writeFileSync(
      path.join(userDataPath, 'trade-helper.json'),
      JSON.stringify({ settings: { unlockCountdownSeconds: 0, managementCountdownSeconds: 5000 } }),
    )
    expect(database.getSettings()).toMatchObject({ unlockCountdownSeconds: 10, managementCountdownSeconds: 120 })
  })

  describe('when the data file is damaged', () => {
    const file = () => path.join(userDataPath, 'trade-helper.json')
    const damagedCopies = () => fs.readdirSync(userDataPath).filter(name => name.includes('.damaged-'))

    beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
    afterEach(() => { vi.restoreAllMocks() })

    it.each(['{"trades": [{"id": "tra', '', 'null', '{"trades": {}}'])(
      'restores the last good copy and keeps the damaged file (%j)', damaged => {
        database.saveTrade(sampleTrade)
        database.setSettings({ theme: 'light' })
        fs.writeFileSync(file(), damaged)

        database.setSettings({ theme: 'dark' })

        expect(database.getAllTrades()).toEqual([sampleTrade])
        expect(database.getSettings().theme).toBe('dark')
        expect(damagedCopies()).toHaveLength(1)
        expect(fs.readFileSync(path.join(userDataPath, damagedCopies()[0]), 'utf-8')).toBe(damaged)
      })

    it('keeps the damaged file when there is no backup', () => {
      fs.writeFileSync(file(), '{"trades": [')

      expect(database.getAllTrades()).toEqual([])
      database.saveTrade(sampleTrade)

      expect(database.getAllTrades()).toEqual([sampleTrade])
      expect(fs.readFileSync(path.join(userDataPath, damagedCopies()[0]), 'utf-8')).toBe('{"trades": [')
    })
  })

  it('refuses to save over a data file it cannot read', () => {
    // Reading a directory fails with an error other than "not found"
    fs.mkdirSync(path.join(userDataPath, 'trade-helper.json'))

    expect(() => database.saveTrade(sampleTrade)).toThrow()
  })

  it('starts fresh, ignoring the backup, when the data file was deleted', () => {
    database.saveTrade(sampleTrade)
    database.setSettings({ theme: 'light' })
    fs.rmSync(path.join(userDataPath, 'trade-helper.json'))

    expect(database.getAllTrades()).toEqual([])
  })

  it('removes deleted trades from the backup too', () => {
    database.saveTrade(sampleTrade)
    database.deleteJournalEntries([sampleTrade.id])

    for (const name of fs.readdirSync(userDataPath)) {
      expect(fs.readFileSync(path.join(userDataPath, name), 'utf-8')).not.toContain(sampleTrade.id)
    }
  })
})
