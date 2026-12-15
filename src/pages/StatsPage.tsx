import React, { useEffect, useState } from 'react'
import type { Trade, JournalEntry } from '../../electron/types'
import { AlertTriangle, TrendingUp, TrendingDown, Award } from 'lucide-react'
import { computeStats } from '../stats'
import type { Stats } from '../stats'

export default function StatsPage() {
  const [stats, setStats] = useState<Stats | null>(null)

  useEffect(() => {
    async function load() {
      const [trades, journals] = await Promise.all([window.api.getAllTrades(), window.api.getAllJournal()])
      setStats(computeStats(trades, journals))
    }
    load()
  }, [])

  if (!stats) return <div className="page-title">Loading...</div>

  if (stats.total === 0) {
    return (
      <div>
        <h1 className="page-title">Stats</h1>
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '48px' }}>
          No data yet. Complete some trades to see your stats.
        </div>
      </div>
    )
  }

  return (
    <div>
      <h1 className="page-title">Stats</h1>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, marginBottom: 20 }}>
        <StatCard label="Total Trades" value={stats.total} icon={<TrendingUp size={20} color="#3b82f6" />} />
        <StatCard label="Win Rate" value={`${stats.winRate}%`} icon={<Award size={20} color="#22c55e" />} color="#22c55e" />
        <StatCard
          label="Total P&L"
          value={`${stats.totalPnl >= 0 ? '+' : ''}${stats.totalPnl}`}
          icon={stats.totalPnl >= 0 ? <TrendingUp size={20} color="#22c55e" /> : <TrendingDown size={20} color="#ef4444" />}
          color={stats.totalPnl >= 0 ? '#22c55e' : '#ef4444'}
        />
        <StatCard label="Discipline Breaks" value={stats.discBreaks} icon={<AlertTriangle size={20} color="#f59e0b" />} color={stats.discBreaks > 0 ? '#f59e0b' : undefined} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <div className="card">
          <h3 style={{ marginBottom: 16, fontWeight: 700 }}>Outcomes</h3>
          <OutcomeBar label="Wins" count={stats.wins} total={stats.total} color="#22c55e" />
          <OutcomeBar label="Losses" count={stats.losses} total={stats.total} color="#ef4444" />
          <OutcomeBar label="Breakeven" count={stats.breakeven} total={stats.total} color="#f59e0b" />
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 16, fontWeight: 700 }}>Averages</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <AverageRow label="Average R:R" value={`1:${stats.avgRR}`} />
            <AverageRow label="Discipline Break Rate" value={`${stats.total > 0 ? Math.round((stats.discBreaks / stats.total) * 100) : 0}%`} warn={stats.discBreaks > 0} />
          </div>
        </div>
      </div>
    </div>
  )
}

function StatCard({ label, value, icon, color }: { label: string; value: string | number; icon: React.ReactNode; color?: string }) {
  return (
    <div className="card" style={{ marginBottom: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
        <span style={{ color: 'var(--text-muted)', fontSize: 12, fontWeight: 600, textTransform: 'uppercase' }}>{label}</span>
        {icon}
      </div>
      <div style={{ fontSize: 28, fontWeight: 800, color: color ?? 'var(--text-primary)' }}>{value}</div>
    </div>
  )
}

function OutcomeBar({ label, count, total, color }: { label: string; count: number; total: number; color: string }) {
  const pct = total > 0 ? (count / total) * 100 : 0
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, fontSize: 13 }}>
        <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
        <span style={{ fontWeight: 700, color }}>{count}</span>
      </div>
      <div style={{ background: 'var(--bg-primary)', borderRadius: 999, height: 6, overflow: 'hidden' }}>
        <div style={{ background: color, width: `${pct}%`, height: '100%', borderRadius: 999, transition: 'width 0.5s' }} />
      </div>
    </div>
  )
}

function AverageRow({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', background: 'var(--bg-primary)', borderRadius: 8, padding: '12px 14px' }}>
      <span style={{ color: 'var(--text-secondary)', fontSize: 13 }}>{label}</span>
      <span style={{ fontWeight: 700, color: warn ? '#f59e0b' : 'var(--text-primary)' }}>{value}</span>
    </div>
  )
}

