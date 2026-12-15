import type { Trade, JournalEntry } from '../electron/types'

export interface Stats {
  total: number
  wins: number
  losses: number
  breakeven: number
  winRate: number
  totalPnl: number
  discBreaks: number
  avgRR: number
}

export function computeStats(trades: Trade[], journals: JournalEntry[]): Stats {
  const completed = trades.filter(trade => trade.status !== 'active')
  const journalByTradeId = new Map(journals.map(journal => [journal.tradeId, journal]))

  let wins = 0
  let losses = 0
  let breakeven = 0
  let totalPnl = 0
  let discBreaks = 0
  let rrSum = 0
  let rrCount = 0

  for (const trade of completed) {
    if (trade.brokeDisc) discBreaks++
    const journal = journalByTradeId.get(trade.id)
    if (!journal) continue

    if (journal.outcome === 'win') wins++
    else if (journal.outcome === 'loss') losses++
    else if (journal.outcome === 'breakeven') breakeven++
    if (journal.pnl !== null) totalPnl += journal.pnl

    if (trade.entryPrice && trade.stopLoss && trade.takeProfit) {
      const slDistance = Math.abs(trade.entryPrice - trade.stopLoss)
      const tpDistance = Math.abs(trade.takeProfit - trade.entryPrice)
      if (slDistance > 0) {
        rrSum += tpDistance / slDistance
        rrCount++
      }
    }
  }

  const judged = wins + losses + breakeven
  return {
    total: completed.length,
    wins,
    losses,
    breakeven,
    winRate: judged > 0 ? Math.round((wins / judged) * 100) : 0,
    totalPnl: Math.round(totalPnl * 100) / 100,
    discBreaks,
    avgRR: rrCount > 0 ? Math.round((rrSum / rrCount) * 100) / 100 : 0,
  }
}
