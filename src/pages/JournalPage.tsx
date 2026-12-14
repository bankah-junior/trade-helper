import React, { useEffect, useState } from 'react'
import type { Trade, JournalEntry } from '../../electron/types'
import { formatDate, riskReward } from '../utils'
import { AlertTriangle } from 'lucide-react'

interface JournalRow {
  trade: Trade
  journal: JournalEntry | null
}

export default function JournalPage() {
  const [rows, setRows] = useState<JournalRow[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function load() {
      const [trades, journals] = await Promise.all([
        window.api.getAllTrades(),
        window.api.getAllJournal(),
      ])
      const journalMap = new Map(journals.map(j => [j.tradeId, j]))
      setRows(
        trades
          .filter(t => t.status !== 'active')
          .map(t => ({ trade: t, journal: journalMap.get(t.id) ?? null }))
      )
      setLoading(false)
    }
    load()
  }, [])

  if (loading) return <div className="page-title">Loading...</div>

  if (rows.length === 0) {
    return (
      <div>
        <h1 className="page-title">Journal</h1>
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '48px' }}>
          No completed trades yet. Lock a trade and let it run.
        </div>
      </div>
    )
  }

  return (
    <div>
      <h1 className="page-title">Journal</h1>
      {rows.map(({ trade, journal }) => (
        <div key={trade.id} className="card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontWeight: 800, fontSize: 18 }}>{trade.symbol}</span>
              <span className={`badge badge-${trade.direction.toLowerCase()}`}>{trade.direction}</span>
              {trade.brokeDisc && (
                <span className="badge badge-broke" title="Discipline break">
                  <AlertTriangle size={10} style={{ marginRight: 3 }} />
                  Broke Discipline
                </span>
              )}
            </div>
            <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>{formatDate(trade.lockedAt)}</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 10, marginBottom: 12 }}>
            <Mini label="Entry" value={trade.entryPrice} />
            <Mini label="SL" value={trade.stopLoss} />
            <Mini label="TP" value={trade.takeProfit} />
            <Mini label="R:R" value={`1:${riskReward(trade.entryPrice, trade.stopLoss, trade.takeProfit)}`} />
          </div>

          {trade.unlockNote && (
            <div style={{ background: 'var(--bg-primary)', borderRadius: 8, padding: '10px 12px', marginBottom: 10, fontSize: 13, color: 'var(--text-secondary)' }}>
              <strong style={{ color: 'var(--text-primary)' }}>Unlock reason: </strong>{trade.unlockNote}
            </div>
          )}

          {journal && (
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 8 }}>
                <span style={{
                  fontWeight: 700, fontSize: 12, padding: '3px 10px', borderRadius: 999,
                  background: journal.outcome === 'win' ? 'rgba(34,197,94,0.15)' : journal.outcome === 'loss' ? 'rgba(239,68,68,0.15)' : 'rgba(245,158,11,0.15)',
                  color: journal.outcome === 'win' ? '#22c55e' : journal.outcome === 'loss' ? '#ef4444' : '#f59e0b',
                }}>
                  {journal.outcome.toUpperCase()}
                </span>
                {journal.pnl !== null && (
                  <span style={{ fontWeight: 700, color: journal.pnl >= 0 ? '#22c55e' : '#ef4444' }}>
                    {journal.pnl >= 0 ? '+' : ''}{journal.pnl}
                  </span>
                )}
              </div>
              {journal.reflection && (
                <p style={{ color: 'var(--text-secondary)', fontSize: 13, lineHeight: 1.6 }}>{journal.reflection}</p>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

function Mini({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: 2 }}>{label}</div>
      <div style={{ fontWeight: 700, fontSize: 14 }}>{value}</div>
    </div>
  )
}

