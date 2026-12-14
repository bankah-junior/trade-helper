import React, { useState, useEffect } from 'react'
import { Lock, Unlock } from 'lucide-react'
import type { Trade, AssetClass, Direction } from '../../electron/types'
import { generateId, riskReward } from '../utils'

const ASSET_CLASSES: AssetClass[] = ['commodity', 'forex', 'crypto', 'index', 'stock']
const TIMEFRAMES = ['M1','M5','M15','M30','H1','H4','D1','W1','MN']

const SYMBOL_SUGGESTIONS: Record<AssetClass, string[]> = {
  commodity: ['XAUUSD','XAGUSD','USOIL','UKOIL','NGAS','XPTUSD'],
  forex: ['EURUSD','GBPUSD','USDJPY','AUDUSD','USDCAD','NZDUSD','USDCHF'],
  crypto: ['BTCUSD','ETHUSD','XRPUSD','SOLUSD','BNBUSD'],
  index: ['US30','US500','NAS100','GER40','UK100'],
  stock: ['AAPL','TSLA','AMZN','NVDA','MSFT'],
}

function emptyForm() {
  return {
    symbol: '',
    assetClass: 'commodity' as AssetClass,
    direction: 'BUY' as Direction,
    entryPrice: '',
    stopLoss: '',
    takeProfit: '',
    lotSize: '',
    timeframe: 'H1',
    notes: '',
    scheduledUnlockAt: '',
  }
}

export default function TradePage() {
  const [form, setForm] = useState(emptyForm())
  const [activeTrade, setActiveTrade] = useState<Trade | null>(null)
  const [loading, setLoading] = useState(true)
  const [locking, setLocking] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    loadActiveTrade()
    // Refresh when lock is released
    const off = window.api.onLockReleased(() => loadActiveTrade())
    return off
  }, [])

  async function loadActiveTrade() {
    setLoading(true)
    const trade = await window.api.getActiveTrade()
    setActiveTrade(trade)
    setLoading(false)
  }

  async function handleLock() {
    setError('')
    const { symbol, entryPrice, stopLoss, takeProfit, lotSize, scheduledUnlockAt } = form

    if (!symbol || !entryPrice || !stopLoss || !takeProfit || !lotSize) {
      setError('Please fill in all required fields.')
      return
    }

    const trade: Trade = {
      id: generateId(),
      symbol: symbol.toUpperCase(),
      assetClass: form.assetClass,
      direction: form.direction,
      entryPrice: Number(entryPrice),
      stopLoss: Number(stopLoss),
      takeProfit: Number(takeProfit),
      lotSize: Number(lotSize),
      timeframe: form.timeframe,
      notes: form.notes,
      status: 'active',
      createdAt: Date.now(),
      lockedAt: Date.now(),
      unlockScheduledAt: scheduledUnlockAt ? new Date(scheduledUnlockAt).getTime() : null,
      unlockedAt: null,
      unlockReason: null,
      unlockNote: null,
      brokeDisc: false,
    }

    setLocking(true)
    await window.api.saveTrade(trade)
    await window.api.lockStart(trade.id, trade.unlockScheduledAt)
    setLocking(false)
    setForm(emptyForm())
    loadActiveTrade()
  }

  const rr = form.entryPrice && form.stopLoss && form.takeProfit
    ? riskReward(Number(form.entryPrice), Number(form.stopLoss), Number(form.takeProfit))
    : null

  if (loading) return <div className="page-title">Loading...</div>

  if (activeTrade) {
    return (
      <div>
        <h1 className="page-title">Active Trade</h1>
        <div className="card" style={{ borderColor: '#3b82f6' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
            <div>
              <span style={{ fontSize: 24, fontWeight: 800 }}>{activeTrade.symbol}</span>
              <span className={`badge badge-${activeTrade.direction.toLowerCase()}`} style={{ marginLeft: 10 }}>
                {activeTrade.direction}
              </span>
              <span className="badge badge-active" style={{ marginLeft: 6 }}>LOCKED</span>
            </div>
            <Lock size={28} color="#3b82f6" />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16, marginBottom: 16 }}>
            <Stat label="Entry" value={activeTrade.entryPrice} />
            <Stat label="Stop Loss" value={activeTrade.stopLoss} color="#ef4444" />
            <Stat label="Take Profit" value={activeTrade.takeProfit} color="#22c55e" />
            <Stat label="Lot Size" value={activeTrade.lotSize} />
            <Stat label="Timeframe" value={activeTrade.timeframe} />
            <Stat label="R:R" value={riskReward(activeTrade.entryPrice, activeTrade.stopLoss, activeTrade.takeProfit) + ':1'} color="#f59e0b" />
          </div>
          {activeTrade.notes && (
            <div style={{ background: 'rgba(59,130,246,0.08)', borderRadius: 8, padding: '12px 14px', marginBottom: 16, color: '#94a3b8', fontSize: 13 }}>
              <strong style={{ color: '#f1f5f9' }}>Plan: </strong>{activeTrade.notes}
            </div>
          )}
          <p style={{ color: '#94a3b8', fontSize: 13, fontStyle: 'italic' }}>
            🔒 MT5 is blocked. The overlay is active. Trust your analysis — let the trade run.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div>
      <h1 className="page-title">New Trade</h1>
      {error && (
        <div style={{ background: 'var(--danger-bg)', border: '1px solid var(--danger)', borderRadius: 8, padding: '10px 14px', marginBottom: 16, color: 'var(--danger)' }}>
          {error}
        </div>
      )}
      <div className="card">
        <div className="form-grid">
          <div className="form-group">
            <label>Asset Class *</label>
            <select value={form.assetClass} onChange={e => setForm(f => ({ ...f, assetClass: e.target.value as AssetClass, symbol: '' }))}>
              {ASSET_CLASSES.map(a => <option key={a} value={a}>{a.charAt(0).toUpperCase() + a.slice(1)}</option>)}
            </select>
          </div>

          <div className="form-group">
            <label>Symbol *</label>
            <input
              list="symbol-list"
              placeholder={`e.g. ${SYMBOL_SUGGESTIONS[form.assetClass][0]}`}
              value={form.symbol}
              onChange={e => setForm(f => ({ ...f, symbol: e.target.value }))}
            />
            <datalist id="symbol-list">
              {SYMBOL_SUGGESTIONS[form.assetClass].map(s => <option key={s} value={s} />)}
            </datalist>
          </div>

          <div className="form-group">
            <label>Direction *</label>
            <div style={{ display: 'flex', gap: 8 }}>
              {(['BUY','SELL'] as Direction[]).map(d => (
                <button
                  key={d}
                  onClick={() => setForm(f => ({ ...f, direction: d }))}
                  style={{
                    flex: 1, padding: '10px', borderRadius: 8, border: 'none', fontWeight: 700, fontSize: 14,
                    background: form.direction === d
                      ? (d === 'BUY' ? '#22c55e' : '#ef4444')
                      : 'var(--bg-input)',
                    color: form.direction === d ? 'white' : 'var(--text-secondary)',
                    cursor: 'pointer',
                  }}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div className="form-group">
            <label>Timeframe *</label>
            <select value={form.timeframe} onChange={e => setForm(f => ({ ...f, timeframe: e.target.value }))}>
              {TIMEFRAMES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>

          <div className="form-group">
            <label>Entry Price *</label>
            <input type="number" step="any" placeholder="0.00000" value={form.entryPrice} onChange={e => setForm(f => ({ ...f, entryPrice: e.target.value }))} />
          </div>

          <div className="form-group">
            <label>Lot Size *</label>
            <input type="number" step="any" placeholder="0.01" value={form.lotSize} onChange={e => setForm(f => ({ ...f, lotSize: e.target.value }))} />
          </div>

          <div className="form-group">
            <label>Stop Loss *</label>
            <input type="number" step="any" placeholder="0.00000" value={form.stopLoss} onChange={e => setForm(f => ({ ...f, stopLoss: e.target.value }))} />
          </div>

          <div className="form-group">
            <label>Take Profit *</label>
            <input type="number" step="any" placeholder="0.00000" value={form.takeProfit} onChange={e => setForm(f => ({ ...f, takeProfit: e.target.value }))} />
          </div>

          {rr !== null && (
            <div className="form-group full-width">
              <div style={{ background: 'rgba(245,158,11,0.1)', borderRadius: 8, padding: '10px 14px', color: '#f59e0b', fontWeight: 700 }}>
                Risk:Reward = 1:{rr}
              </div>
            </div>
          )}

          <div className="form-group full-width">
            <label>Auto-unlock at (optional)</label>
            <input type="datetime-local" value={form.scheduledUnlockAt} onChange={e => setForm(f => ({ ...f, scheduledUnlockAt: e.target.value }))} />
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Leave blank to unlock manually only.</span>
          </div>

          <div className="form-group full-width">
            <label>Trade plan / notes</label>
            <textarea placeholder="Why are you in this trade? What's your reasoning?" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
          </div>
        </div>

        <div style={{ marginTop: 24 }}>
          <button className="btn btn-primary" onClick={handleLock} disabled={locking} style={{ width: '100%', justifyContent: 'center', padding: '14px' }}>
            <Lock size={18} />
            {locking ? 'Activating Lock...' : 'Activate Lock Mode'}
          </button>
        </div>
      </div>
    </div>
  )
}

function Stat({ label, value, color }: { label: string; value: string | number; color?: string }) {
  return (
    <div style={{ background: 'var(--bg-primary)', borderRadius: 8, padding: '12px 14px' }}>
      <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 700, color: color ?? 'var(--text-primary)' }}>{value}</div>
    </div>
  )
}

