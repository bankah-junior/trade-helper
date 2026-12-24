import type { PriceAlertMode, Trade } from './types'

type PriceAlertSettings = Pick<Trade, 'entryPrice' | 'direction' | 'priceAlertMode'> &
  Partial<Pick<Trade, 'priceAlertValues' | 'priceAlertValue' | 'priceAlertReference' | 'pointSize'>>

export const DEFAULT_PRICE_SYMBOL_MAPPINGS: Record<string, string> = {
  GOLD: 'XAUUSD',
  NAS100: 'USTEC_X100',
  US100: 'USTEC_X100',
}

export function resolvePriceSymbol(
  mt5Symbol: string,
  mappings: Record<string, string>,
): string {
  const normalize = (symbol: string) => symbol.trim().toUpperCase()
  const exact = Object.entries(mappings).find(([source]) => normalize(source) === normalize(mt5Symbol))
  if (exact?.[1]?.trim()) return exact[1].trim().toUpperCase()

  const baseSymbol = normalize(mt5Symbol).replace(/\.(?:m|pro|raw|ecn|cash|c|a|i|x)$/i, '')
  if (baseSymbol !== normalize(mt5Symbol)) {
    const baseMapping = Object.entries(mappings).find(([source]) => normalize(source) === baseSymbol)
    if (baseMapping?.[1]?.trim()) return baseMapping[1].trim().toUpperCase()
  }
  return baseSymbol
}

export interface PriceAlertTarget {
  value: number
  target: number
}

export function getPriceAlertTargets(trade: PriceAlertSettings): PriceAlertTarget[] {
  if (!isPriceAlertMode(trade.priceAlertMode)) return []
  const values = trade.priceAlertValues ??
    (trade.priceAlertValue !== null && trade.priceAlertValue !== undefined ? [trade.priceAlertValue] : [])
  const validValues = values.filter(value => Number.isFinite(value) && value > 0)

  if (trade.priceAlertMode === 'price') {
    return [...new Set(validValues)].map(value => ({ value, target: value }))
  }
  const pointSize = trade.pointSize
  if (typeof pointSize !== 'number' || !Number.isFinite(pointSize) || pointSize <= 0) return []

  const direction = trade.direction === 'BUY' ? 1 : -1
  return [...new Set(validValues)].map(value => ({
    value,
    target: trade.entryPrice + direction * value * pointSize,
  }))
}

export function getPriceAlertTarget(trade: PriceAlertSettings): number | null {
  return getPriceAlertTargets(trade)[0]?.target ?? null
}

export function hasReachedPriceAlert(
  trade: PriceAlertSettings,
  price: number,
  target: number,
): boolean {
  if (!Number.isFinite(price)) return false
  // A price level can lie between entry and the current price, so compare with where
  // the price was when the alert was set. Points are always measured from entry.
  const start = trade.priceAlertMode === 'price' && trade.priceAlertReference
    ? trade.priceAlertReference
    : trade.entryPrice
  return target >= start ? price >= target : price <= target
}

export function isPriceAlertMode(mode: PriceAlertMode | undefined): mode is 'price' | 'points' {
  return mode === 'price' || mode === 'points'
}
