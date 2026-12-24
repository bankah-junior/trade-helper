import { describe, expect, it } from 'vitest'
import {
  getPriceAlertTarget,
  getPriceAlertTargets,
  hasReachedPriceAlert,
  isPriceAlertMode,
  resolvePriceSymbol,
} from '../../electron/priceAlert'

describe('price alert target calculations', () => {
  it('resolves standard, custom, and broker-suffixed symbols', () => {
    const mappings = { GOLD: 'XAUUSD', NAS100: 'USTEC_X100', EURUSD: 'EURUSD.pro' }

    expect(resolvePriceSymbol('GOLD', mappings)).toBe('XAUUSD')
    expect(resolvePriceSymbol('Nas100', mappings)).toBe('USTEC_X100')
    expect(resolvePriceSymbol('eurusd.pro', mappings)).toBe('EURUSD.PRO')
    expect(resolvePriceSymbol('GBPUSD.m', mappings)).toBe('GBPUSD')
    expect(resolvePriceSymbol(' USDJPY ', mappings)).toBe('USDJPY')
  })

  it('prefers an exact symbol mapping over a base-symbol mapping', () => {
    expect(resolvePriceSymbol('GOLD.m', { GOLD: 'XAUUSD', 'GOLD.M': 'XAUUSD.r' })).toBe('XAUUSD.R')
  })

  it('returns unique positive custom price targets and supports the legacy single value', () => {
    const multi = getPriceAlertTargets({
      entryPrice: 1.1,
      direction: 'BUY',
      priceAlertMode: 'price',
      priceAlertValues: [1.2, 1.2, 0, -1, Number.NaN],
    })
    expect(multi).toEqual([{ value: 1.2, target: 1.2 }])

    expect(getPriceAlertTarget({
      entryPrice: 1.1,
      direction: 'BUY',
      priceAlertMode: 'price',
      priceAlertValue: 1.25,
    })).toBe(1.25)
  })

  it('calculates multiple favorable point targets in the trade direction', () => {
    const buyTargets = getPriceAlertTargets({
      entryPrice: 2000,
      direction: 'BUY',
      priceAlertMode: 'points',
      priceAlertValues: [10, 25],
      pointSize: 0.1,
    })
    const sellTargets = getPriceAlertTargets({
      entryPrice: 2000,
      direction: 'SELL',
      priceAlertMode: 'points',
      priceAlertValues: [10, 25],
      pointSize: 0.1,
    })

    expect(buyTargets).toEqual([
      { value: 10, target: 2001 },
      { value: 25, target: 2002.5 },
    ])
    expect(sellTargets).toEqual([
      { value: 10, target: 1999 },
      { value: 25, target: 1997.5 },
    ])
  })

  it('rejects invalid point sizes and disabled modes', () => {
    expect(getPriceAlertTargets({
      entryPrice: 2000,
      direction: 'BUY',
      priceAlertMode: 'points',
      priceAlertValues: [10],
      pointSize: 0,
    })).toEqual([])
    expect(getPriceAlertTargets({
      entryPrice: 2000,
      direction: 'BUY',
      priceAlertMode: 'none',
      priceAlertValues: [10],
      pointSize: 0.1,
    })).toEqual([])
    expect(isPriceAlertMode('price')).toBe(true)
    expect(isPriceAlertMode('none')).toBe(false)
  })

  it('detects an alert at the boundary, and rejects prices moving the wrong way or non-finite prices', () => {
    const buy = { entryPrice: 100, direction: 'BUY' as const, priceAlertMode: 'price' as const }
    const sell = { entryPrice: 100, direction: 'SELL' as const, priceAlertMode: 'price' as const }

    expect(hasReachedPriceAlert(buy, 110, 110)).toBe(true)
    expect(hasReachedPriceAlert(buy, 109.99, 110)).toBe(false)
    expect(hasReachedPriceAlert(sell, 90, 90)).toBe(true)
    expect(hasReachedPriceAlert(sell, 90.01, 90)).toBe(false)
    expect(hasReachedPriceAlert(buy, Number.NaN, 110)).toBe(false)
  })

  it('waits for a pullback to a level between entry and the price when the alert was set', () => {
    const buy = {
      entryPrice: 100, direction: 'BUY' as const, priceAlertMode: 'price' as const, priceAlertReference: 120,
    }
    expect(hasReachedPriceAlert(buy, 120, 110)).toBe(false)
    expect(hasReachedPriceAlert(buy, 110, 110)).toBe(true)
    expect(hasReachedPriceAlert(buy, 125, 130)).toBe(false)
    expect(hasReachedPriceAlert({ ...buy, priceAlertMode: 'points' }, 120, 110)).toBe(true)
  })
})
