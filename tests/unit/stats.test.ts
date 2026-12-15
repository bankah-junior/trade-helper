import { describe, expect, it } from 'vitest'
import type { Trade, JournalEntry } from '../../electron/types'
import { computeStats } from '../../src/stats'

function trade(overrides: Partial<Trade> & Pick<Trade, 'id' | 'status'>): Trade {
  return {
    symbol: 'EURUSD',
    assetClass: 'forex',
    direction: 'BUY',
    entryPrice: 1.1,
    stopLoss: 1.09,
    takeProfit: 1.12,
    lotSize: 0.1,
    notes: '',
    priceAlertMode: 'none',
    createdAt: 1,
    lockedAt: 1,
    unlockScheduledAt: null,
    unlockedAt: null,
    unlockReason: null,
    unlockNote: null,
    brokeDisc: false,
    ...overrides,
  }
}

function journal(overrides: Partial<JournalEntry> & Pick<JournalEntry, 'id' | 'tradeId' | 'outcome'>): JournalEntry {
  return {
    pnl: null,
    reflection: '',
    createdAt: 1,
    ...overrides,
  }
}

describe('trade statistics', () => {
  it('summarizes completed outcomes, win rate, P&L, discipline breaks, and average R:R', () => {
    const trades = [
      trade({ id: 'win', status: 'completed', brokeDisc: true, entryPrice: 100, stopLoss: 90, takeProfit: 120 }),
      trade({ id: 'loss', status: 'completed', entryPrice: 100, stopLoss: 110, takeProfit: 80 }),
      trade({ id: 'flat', status: 'completed', entryPrice: 50, stopLoss: 45, takeProfit: 60 }),
      trade({ id: 'active', status: 'active', brokeDisc: true }),
      trade({ id: 'no-journal', status: 'cancelled' }),
    ]
    const journals = [
      journal({ id: 'j-win', tradeId: 'win', outcome: 'win', pnl: 25 }),
      journal({ id: 'j-loss', tradeId: 'loss', outcome: 'loss', pnl: -10 }),
      journal({ id: 'j-flat', tradeId: 'flat', outcome: 'breakeven', pnl: 3.333 }),
    ]

    expect(computeStats(trades, journals)).toEqual({
      total: 4,
      wins: 1,
      losses: 1,
      breakeven: 1,
      winRate: 33,
      totalPnl: 18.33,
      discBreaks: 1,
      avgRR: 2,
    })
  })

  it('returns zeroed outcome metrics when there are no completed trades', () => {
    expect(computeStats([trade({ id: 'active', status: 'active' })], [])).toEqual({
      total: 0,
      wins: 0,
      losses: 0,
      breakeven: 0,
      winRate: 0,
      totalPnl: 0,
      discBreaks: 0,
      avgRR: 0,
    })
  })

  it('counts completed trades without journal entries but does not invent an outcome or P&L', () => {
    expect(computeStats([trade({ id: 'finished', status: 'completed', brokeDisc: true })], [])).toMatchObject({
      total: 1,
      wins: 0,
      losses: 0,
      breakeven: 0,
      winRate: 0,
      totalPnl: 0,
      discBreaks: 1,
      avgRR: 0,
    })
  })
})
