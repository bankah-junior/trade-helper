import React, { useState, useEffect } from 'react'
import { Lock, Download, AlertCircle, RefreshCw } from 'lucide-react'
import type { Trade, AssetClass, Direction, Mt5Position } from '../../electron/types'
import { generateId, riskReward } from '../utils'

const ASSET_CLASSES: AssetClass[] = ['commodity', 'forex', 'crypto', 'index', 'stock']

const SYMBOL_SUGGESTIONS: Record<AssetClass, string[]> = {
  commodity: ['XAUUSD','XAGUSD','USOIL','UKOIL','NGAS'],
  forex:     ['EURUSD','GBPUSD','USDJPY','AUDUSD','USDCAD'],
  crypto:    ['BTCUSD','ETHUSD','XRPUSD','SOLUSD'],
  index:     ['US30','US500','NAS100','GER40','UK100'],
  stock:     ['AAPL','TSLA','AMZN','NVDA','MSFT'],
}

function emptyForm() {
  return {
    symbol: '', assetClass: 'commodity' as AssetClass,
    direction: 'BUY' as Direction,
    entryPrice: '', stopLoss: '', takeProfit: '', lotSize: '',
    notes: '', scheduledUnlockAt: '',
  }
}

export default function TradePage() {
  const [form, setForm] = useState(emptyForm())
  const [activeTrade, setActiveTrade] = useState<Trade | null>(null)
  const [loading, setLoading] = useState(true)
  const [locking, setLocking] = useState(false)
  const [fetching, setFetching] = useState(false)
  const [positions, setPositions] = useState<Mt5Position[]>([])
  const [fetchError, setFetchError] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    loadActiveTrade()
    const off = window.api.onLockReleased(() => loadActiveTrade())
    return off
  }, [])

  async function loadActiveTrade() {
    setLoading(true)
    setActiveTrade(await window.api.getActiveTrade())
    setLoading(false)
  }

  async function fetchFromMt5() {
    setFetching(true)
    setFetchError('')
    setPositions([])
    const result = await window.api.mt5FetchPositions()
    setFetching(false)
    if ('error' in result) {
      setFetchError(result.error)
      return
    }
    if (result.length === 0) {
      setFetchError('No open positions found in MT5.')
      return
    }
    setPositions(result)
    // Auto-select if only one position
    if (result.length === 1) applyPosition(result[0])
  }

  function applyPosition(p: Mt5Position) {
    setForm(f => ({
      ...f,
      symbol: p.symbol,
      assetClass: p.assetClass,
      direction: p.direction,
      entryPrice: String(p.entryPrice),
      stopLoss: String(p.stopLoss),
      takeProfit: String(p.takeProfit),
      lotSize: String(p.lotSize),
    }))
    setPositions([])
  }

  async function handleLock() {
    setError('')
    const { symbol, entryPrice, stopLoss, takeProfit, lotSize, scheduledUnlockAt } = form
    if (!symbol || !entryPrice || !stopLoss || !takeProfit || !lotSize) {
      setError('Fill in all required fields.')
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
      notes: form.notes,
      status: 'active',
      createdAt: Date.now(),
      lockedAt: Date.now(),
      unlockScheduledAt: scheduledUnlockAt ? new Date(scheduledUnlockAt).getTime() : null,
      unlockedAt: null, unlockReason: null, unlockNote: null, brokeDisc: false,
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
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 26, fontWeight: 800 }}>{activeTrade.symbol}</span>
              <span className={`badge badge-${activeTrade.direction.toLowerCase()}`}>{activeTrade.direction}</span>
              <span className="badge badge-active">LOCKED</span>
            </div>
            <Lock size={26} color="#3b82f6" />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 12, marginBottom: 16 }}>
            <Stat label="Entry" value={activeTrade.entryPrice} />
            <Stat label="Stop Loss" value={activeTrade.stopLoss} color="#ef4444" />
            <Stat label="Take Profit" value={activeTrade.takeProfit} color="#22c55e" />
            <Stat label="Lot Size" value={activeTrade.lotSize} />
            <Stat label="R:R" value={`1:${riskReward(activeTrade.entryPrice, activeTrade.stopLoss, activeTrade.takeProfit)}`} color="#f59e0b" />
          </div>
          {activeTrade.notes && (
            <div style={{ background:'rgba(59,130,246,0.08)', borderRadius:8, padding:'12px 14px', color:'#94a3b8', fontSize:13 }}>
              <strong style={{ color:'#f1f5f9' }}>Plan: </strong>{activeTrade.notes}
            </div>
          )}
          <p style={{ marginTop:14, color:'#64748b', fontSize:13, fontStyle:'italic' }}>
            🔒 MT5 is suspended. The overlay is running. Trust your plan.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div>
      <h1 className="page-title">New Trade</h1>

      {/* MT5 Import */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom: positions.length ? 16 : 0 }}>
          <div>
            <div style={{ fontWeight:700, marginBottom:3 }}>Import from MT5</div>
            <div style={{ fontSize:12, color:'var(--text-muted)' }}>Reads your open position automatically — no manual typing</div>
          </div>
          <button className="btn btn-primary" onClick={fetchFromMt5} disabled={fetching} style={{ gap:8 }}>
            {fetching ? <RefreshCw size={15} style={{ animation:'spin 1s linear infinite' }} /> : <Download size={15} />}
            {fetching ? 'Connecting...' : 'Fetch from MT5'}
          </button>
        </div>

        {fetchError && (
          <div style={{ display:'flex', gap:8, alignItems:'flex-start', background:'var(--danger-bg)', border:'1px solid var(--danger)', borderRadius:8, padding:'10px 14px', color:'var(--danger)', fontSize:13, marginTop:12 }}>
            <AlertCircle size={15} style={{ marginTop:1, flexShrink:0 }} />
            {fetchError}
          </div>
        )}

        {positions.length > 1 && (
          <div style={{ marginTop:12 }}>
            <div style={{ fontSize:12, color:'var(--text-muted)', marginBottom:8, fontWeight:600, textTransform:'uppercase' }}>
              {positions.length} open positions — select one:
            </div>
            {positions.map(p => (
              <button key={p.ticket} onClick={() => applyPosition(p)} style={{
                display:'flex', justifyContent:'space-between', alignItems:'center',
                width:'100%', background:'var(--bg-input)', border:'1px solid var(--border)',
                borderRadius:8, padding:'10px 14px', marginBottom:6, cursor:'pointer',
                color:'var(--text-primary)', fontSize:13,
              }}>
                <span style={{ fontWeight:700 }}>{p.symbol}</span>
                <span style={{ color: p.direction==='BUY' ? '#22c55e' : '#ef4444', fontWeight:700 }}>{p.direction}</span>
                <span style={{ color:'var(--text-muted)' }}>@ {p.entryPrice}</span>
                <span style={{ color: p.profit >= 0 ? '#22c55e' : '#ef4444' }}>
                  {p.profit >= 0 ? '+' : ''}{p.profit.toFixed(2)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {error && (
        <div style={{ background:'var(--danger-bg)', border:'1px solid var(--danger)', borderRadius:8, padding:'10px 14px', marginBottom:16, color:'var(--danger)', fontSize:13 }}>
          {error}
        </div>
      )}

      <div className="card">
        <div className="form-grid">
          <div className="form-group">
            <label>Asset Class *</label>
            <select value={form.assetClass} onChange={e => setForm(f => ({ ...f, assetClass: e.target.value as AssetClass, symbol:'' }))}>
              {ASSET_CLASSES.map(a => <option key={a} value={a}>{a.charAt(0).toUpperCase()+a.slice(1)}</option>)}
            </select>
          </div>

          <div className="form-group">
            <label>Symbol *</label>
            <input list="sym-list" placeholder={`e.g. ${SYMBOL_SUGGESTIONS[form.assetClass][0]}`}
              value={form.symbol} onChange={e => setForm(f => ({ ...f, symbol: e.target.value }))} />
            <datalist id="sym-list">
              {SYMBOL_SUGGESTIONS[form.assetClass].map(s => <option key={s} value={s} />)}
            </datalist>
          </div>

          <div className="form-group">
            <label>Direction *</label>
            <div style={{ display:'flex', gap:8 }}>
              {(['BUY','SELL'] as Direction[]).map(d => (
                <button key={d} onClick={() => setForm(f => ({ ...f, direction:d }))} style={{
                  flex:1, padding:'10px', borderRadius:8, border:'none', fontWeight:700, fontSize:14, cursor:'pointer',
                  background: form.direction===d ? (d==='BUY' ? '#22c55e' : '#ef4444') : 'var(--bg-input)',
                  color: form.direction===d ? 'white' : 'var(--text-secondary)',
                }}>
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div className="form-group">
            <label>Lot Size *</label>
            <input type="number" step="any" placeholder="0.01" value={form.lotSize}
              onChange={e => setForm(f => ({ ...f, lotSize: e.target.value }))} />
          </div>

          <div className="form-group">
            <label>Entry Price *</label>
            <input type="number" step="any" placeholder="0.00000" value={form.entryPrice}
              onChange={e => setForm(f => ({ ...f, entryPrice: e.target.value }))} />
          </div>

          <div className="form-group">
            <label>Stop Loss *</label>
            <input type="number" step="any" placeholder="0.00000" value={form.stopLoss}
              onChange={e => setForm(f => ({ ...f, stopLoss: e.target.value }))} />
          </div>

          <div className="form-group">
            <label>Take Profit *</label>
            <input type="number" step="any" placeholder="0.00000" value={form.takeProfit}
              onChange={e => setForm(f => ({ ...f, takeProfit: e.target.value }))} />
          </div>

          {rr !== null && (
            <div className="form-group" style={{ justifyContent:'flex-end' }}>
              <label>Risk : Reward</label>
              <div style={{ background:'rgba(245,158,11,0.1)', borderRadius:8, padding:'10px 14px', color:'#f59e0b', fontWeight:800, fontSize:18 }}>
                1 : {rr}
              </div>
            </div>
          )}

          <div className="form-group full-width">
            <label>Auto-unlock at (optional)</label>
            <input type="datetime-local" value={form.scheduledUnlockAt}
              onChange={e => setForm(f => ({ ...f, scheduledUnlockAt: e.target.value }))} />
            <span style={{ fontSize:11, color:'var(--text-muted)' }}>Leave blank for manual unlock only.</span>
          </div>

          <div className="form-group full-width">
            <label>Trade plan / notes</label>
            <textarea placeholder="Why are you in this trade? What's the setup?" value={form.notes}
              onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
          </div>
        </div>

        <button className="btn btn-primary" onClick={handleLock} disabled={locking}
          style={{ width:'100%', justifyContent:'center', padding:'14px', marginTop:20, fontSize:15 }}>
          <Lock size={18} />
          {locking ? 'Activating...' : 'Activate Lock Mode'}
        </button>
      </div>
    </div>
  )
}

function Stat({ label, value, color }: { label: string; value: string | number; color?: string }) {
  return (
    <div style={{ background:'var(--bg-primary)', borderRadius:8, padding:'12px 14px' }}>
      <div style={{ fontSize:11, color:'var(--text-muted)', fontWeight:600, textTransform:'uppercase', letterSpacing:'0.05em', marginBottom:4 }}>{label}</div>
      <div style={{ fontSize:18, fontWeight:700, color: color ?? 'var(--text-primary)' }}>{value}</div>
    </div>
  )
}
