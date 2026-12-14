import React, { useState, useEffect, useCallback } from 'react'
import { Lock, Download, AlertCircle, RefreshCw, AlertTriangle, X, Zap, Plus } from 'lucide-react'
import type { Trade, AssetClass, Mt5Position, PriceAlertMode } from '../../electron/types'
import { generateId, riskReward } from '../utils'
import { getPriceAlertTargets } from '../../electron/priceAlert'

// ── New-position toast ────────────────────────────────────────────────────────

function NewPositionToast({ pos, onLock, onDismiss }: {
  pos: Mt5Position
  onLock: (pos: Mt5Position) => void
  onDismiss: () => void
}) {
  return (
    <div style={{
      position: 'fixed', top: 20, right: 20, zIndex: 1000,
      background: '#1e293b', border: '1px solid #3b82f6',
      borderRadius: 12, padding: '16px 20px', minWidth: 300,
      boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
      display: 'flex', flexDirection: 'column', gap: 12,
      animation: 'slideIn 0.2s ease',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Zap size={16} color="#f59e0b" />
          <span style={{ fontSize: 12, fontWeight: 700, color: '#f59e0b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            New Position Detected
          </span>
        </div>
        <button onClick={onDismiss} style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', padding: 2 }}>
          <X size={14} />
        </button>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ fontSize: 22, fontWeight: 800 }}>{pos.symbol}</span>
        <span style={{
          padding: '2px 10px', borderRadius: 999, fontSize: 12, fontWeight: 700,
          background: pos.direction === 'BUY' ? 'rgba(34,197,94,0.15)' : 'rgba(239,68,68,0.15)',
          color: pos.direction === 'BUY' ? '#22c55e' : '#ef4444',
        }}>{pos.direction}</span>
        <span style={{ fontSize: 13, color: '#64748b' }}>@ {pos.entryPrice}</span>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button onClick={onDismiss} style={{
          flex: 1, padding: '9px', borderRadius: 8, border: '1px solid #334155',
          background: 'transparent', color: '#94a3b8', fontSize: 13, fontWeight: 600, cursor: 'pointer',
        }}>
          Dismiss
        </button>
        <button onClick={() => onLock(pos)} style={{
          flex: 1, padding: '9px', borderRadius: 8, border: 'none',
          background: '#3b82f6', color: 'white', fontSize: 13, fontWeight: 700, cursor: 'pointer',
        }}>
          <Lock size={13} style={{ marginRight: 6, verticalAlign: 'middle' }} />
          Lock it
        </button>
      </div>
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function TradePage() {
  const [activeTrade, setActiveTrade] = useState<Trade | null>(null)
  const [loading, setLoading] = useState(true)

  // Fetched position state (auto-fill source)
  const [position, setPosition] = useState<Mt5Position | null>(null)
  const [fetching, setFetching] = useState(false)
  const [fetchError, setFetchError] = useState('')
  const [multiPositions, setMultiPositions] = useState<Mt5Position[]>([])

  // The only user-editable fields
  const [notes, setNotes] = useState('')
  const [scheduledUnlockAt, setScheduledUnlockAt] = useState('')
  const [priceAlertMode, setPriceAlertMode] = useState<PriceAlertMode>('none')
  const [priceAlertValues, setPriceAlertValues] = useState<string[]>([])

  // Validation / lock state
  const [noSlWarning, setNoSlWarning] = useState(false)
  const [noTpWarning, setNoTpWarning] = useState(false)
  const [locking, setLocking] = useState(false)
  const [error, setError] = useState('')

  // Auto-detect toast
  const [detectedPos, setDetectedPos] = useState<Mt5Position | null>(null)

  useEffect(() => {
    loadActiveTrade()
    // Start the auto-detection poller
    window.api.mt5PollStart()
    // Listen for new positions
    const off = window.api.onNewPosition(pos => setDetectedPos(pos))
    const offLock = window.api.onLockReleased(() => {
      loadActiveTrade()
      window.api.mt5PollStart()
    })
    // Don't stop the poller on unmount — it runs in the background
    return () => { off(); offLock() }
  }, [])

  async function loadActiveTrade() {
    setLoading(true)
    setActiveTrade(await window.api.getActiveTrade())
    setLoading(false)
  }

  async function fetchFromMt5() {
    setFetching(true)
    setFetchError('')
    setMultiPositions([])
    setPosition(null)
    const result = await window.api.mt5FetchPositions()
    setFetching(false)
    if ('error' in result) { setFetchError(result.error); return }
    if (result.length === 0) { setFetchError('No open positions found in MT5.'); return }
    if (result.length === 1) { applyPosition(result[0]); return }
    setMultiPositions(result)
  }

  function applyPosition(pos: Mt5Position) {
    setPosition(pos)
    setMultiPositions([])
    setFetchError('')
    setPriceAlertMode('none')
    setPriceAlertValues([])
    // MT5 returns 0.0 for no SL/TP — treat anything < 0.000001 as "not set"
    setNoSlWarning(pos.stopLoss < 0.000001)
    setNoTpWarning(pos.takeProfit < 0.000001)
  }

  const rr = position
    ? riskReward(position.entryPrice, position.stopLoss, position.takeProfit)
    : null
  const priceAlertTargets = position && priceAlertMode !== 'none'
    ? priceAlertValues.map(value => getPriceAlertTargets({
        entryPrice: position.entryPrice,
        direction: position.direction,
        priceAlertMode,
        priceAlertValues: [Number(value)],
        pointSize: position.pointSize,
      })[0] ?? null)
    : []

  async function handleLock(overridePos?: Mt5Position) {
    const src = overridePos ?? position
    if (!src) { setError('Fetch a position from MT5 first.'); return }

    // Hard block: no SL
    if (src.stopLoss < 0.000001) {
      setNoSlWarning(true)
      setError('Set a Stop Loss in MT5 before locking. Your account is unprotected without one.')
      return
    }

    const alertValues = priceAlertValues.map(Number)
    if (src === position && priceAlertMode !== 'none' &&
        (alertValues.length === 0 ||
         alertValues.some(value => !Number.isFinite(value) || value <= 0) ||
         new Set(alertValues).size !== alertValues.length ||
         (priceAlertMode === 'points' && (!src.pointSize || src.pointSize <= 0)))) {
      setError(priceAlertMode === 'points' && !src.pointSize
        ? 'MT5 did not provide the symbol point size. Choose a custom price alert instead.'
        : 'Enter one or more unique, positive price alert values.')
      return
    }

    setError('')
    const trade: Trade = {
      id: generateId(),
      symbol: src.symbol,
      assetClass: src.assetClass,
      direction: src.direction,
      entryPrice: src.entryPrice,
      stopLoss: src.stopLoss,
      takeProfit: src.takeProfit,
      lotSize: src.lotSize,
      notes,
      priceAlertMode: src === position ? priceAlertMode : 'none',
      priceAlertValues: src === position && priceAlertMode !== 'none' ? alertValues : [],
      priceAlertValue: src === position && priceAlertMode !== 'none' ? alertValues[0] : null,
      pointSize: src.pointSize,
      priceAlertTriggered: false,
      priceAlertTriggeredPrice: null,
      priceAlertEvents: [],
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
    setPosition(null)
    setNotes('')
    setScheduledUnlockAt('')
    loadActiveTrade()
  }

  if (loading) return <div className="page-title">Loading...</div>

  return (
    <div>
      {/* Auto-detect toast */}
      {detectedPos && (
        <NewPositionToast
          pos={detectedPos}
          onLock={pos => { setDetectedPos(null); handleLock(pos) }}
          onDismiss={() => setDetectedPos(null)}
        />
      )}

      <h1 className="page-title">Trade</h1>

      {activeTrade ? (
        // ── Active trade summary (locked) ──────────────────────────────────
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
            <Stat label="Entry"       value={activeTrade.entryPrice} />
            <Stat label="Stop Loss"   value={activeTrade.stopLoss}   color="#ef4444" />
            <Stat label="Take Profit" value={activeTrade.takeProfit} color="#22c55e" />
            <Stat label="Lot Size"    value={activeTrade.lotSize} />
            <Stat label="R:R"         value={`1:${riskReward(activeTrade.entryPrice, activeTrade.stopLoss, activeTrade.takeProfit)}`} color="#f59e0b" />
          </div>
          {activeTrade.notes && (
            <div style={{ background:'rgba(59,130,246,0.08)', borderRadius:8, padding:'12px 14px', color:'#94a3b8', fontSize:13 }}>
              <strong style={{ color:'#f1f5f9' }}>Plan: </strong>{activeTrade.notes}
            </div>
          )}
          <p style={{ marginTop:14, color:'#64748b', fontSize:13, fontStyle:'italic' }}>
            🔒 MT5 is killed. The relaunch blocker is active. Trust your plan.
          </p>
          <div style={{ display:'flex', gap:8, marginTop:12 }}>
            <button
              onClick={() => window.api.widgetShow()}
              style={{ background:'transparent', border:'1px solid var(--border)', borderRadius:8, padding:'7px 14px', color:'var(--text-muted)', fontSize:12, cursor:'pointer' }}>
              Show widget
            </button>
            <button
              onClick={async () => {
                if (window.confirm('Clear this lock? Only do this if the trade is already closed.')) {
                  await window.api.updateTrade(activeTrade.id, { status: 'completed', unlockedAt: Date.now(), unlockReason: 'manual_close', unlockNote: 'Cleared stale lock', brokeDisc: false })
                  loadActiveTrade()
                }
              }}
              style={{ background:'transparent', border:'1px solid var(--border)', borderRadius:8, padding:'7px 14px', color:'var(--text-muted)', fontSize:12, cursor:'pointer' }}>
              Clear stale lock
            </button>
          </div>
        </div>
      ) : (
        // ── New trade setup ────────────────────────────────────────────────
        <>
          {/* Step 1 — fetch position */}
          <div className="card">
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
              <div>
                <div style={{ fontWeight:700, marginBottom:3 }}>Import from MT5</div>
                <div style={{ fontSize:12, color:'var(--text-muted)' }}>
                  Reads your open position — symbol, direction, entry, SL, TP, lot size
                </div>
              </div>
              <button className="btn btn-primary" onClick={fetchFromMt5} disabled={fetching}>
                {fetching
                  ? <><RefreshCw size={14} style={{ animation:'spin 1s linear infinite' }} /> Connecting...</>
                  : <><Download size={14} /> Fetch from MT5</>}
              </button>
            </div>

            {fetchError && (
              <div style={{ display:'flex', gap:8, alignItems:'flex-start', background:'var(--danger-bg)', border:'1px solid var(--danger)', borderRadius:8, padding:'10px 14px', color:'var(--danger)', fontSize:13, marginTop:14 }}>
                <AlertCircle size={14} style={{ marginTop:1, flexShrink:0 }} />
                {fetchError}
              </div>
            )}

            {multiPositions.length > 0 && (
              <div style={{ marginTop:14 }}>
                <div style={{ fontSize:11, color:'var(--text-muted)', marginBottom:8, fontWeight:700, textTransform:'uppercase' }}>
                  {multiPositions.length} open positions — pick one:
                </div>
                {multiPositions.map(p => (
                  <button key={p.ticket} onClick={() => applyPosition(p)} style={{
                    display:'flex', justifyContent:'space-between', alignItems:'center',
                    width:'100%', background:'var(--bg-input)', border:'1px solid var(--border)',
                    borderRadius:8, padding:'10px 14px', marginBottom:6, cursor:'pointer', color:'var(--text-primary)', fontSize:13,
                  }}>
                    <span style={{ fontWeight:800 }}>{p.symbol}</span>
                    <span style={{ color: p.direction==='BUY'?'#22c55e':'#ef4444', fontWeight:700 }}>{p.direction}</span>
                    <span style={{ color:'var(--text-muted)' }}>@ {p.entryPrice}</span>
                    <span style={{ color: p.profit>=0?'#22c55e':'#ef4444', fontWeight:700 }}>
                      {p.profit>=0?'+':''}{p.profit.toFixed(2)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Step 2 — position preview (read-only) */}
          {position && (
            <div className="card" style={{ borderColor: position.direction==='BUY'?'rgba(34,197,94,0.3)':'rgba(239,68,68,0.3)' }}>
              <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:16 }}>
                <span style={{ fontSize:22, fontWeight:800 }}>{position.symbol}</span>
                <span className={`badge badge-${position.direction.toLowerCase()}`}>{position.direction}</span>
                <span style={{ fontSize:12, color:'var(--text-muted)', marginLeft:'auto' }}>
                  Auto-filled from MT5 · <button onClick={fetchFromMt5} style={{ background:'none',border:'none',color:'var(--accent)',cursor:'pointer',fontSize:12,padding:0 }}>Refresh</button>
                </span>
              </div>

              <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:10, marginBottom:14 }}>
                <ReadOnlyStat label="Entry"       value={position.entryPrice} />
                <ReadOnlyStat label="Stop Loss"   value={position.stopLoss}   color={position.stopLoss===0?'#ef4444':undefined} />
                <ReadOnlyStat label="Take Profit" value={position.takeProfit} color={position.takeProfit===0?'#64748b':undefined} />
                <ReadOnlyStat label="Lot Size"    value={position.lotSize} />
                <ReadOnlyStat label="Live P&L"    value={`${position.profit>=0?'+':''}${position.profit.toFixed(2)}`} color={position.profit>=0?'#22c55e':'#ef4444'} />
                {rr && <ReadOnlyStat label="R:R" value={`1:${rr}`} color="#f59e0b" />}
              </div>

              {/* SL warning — hard block */}
              {noSlWarning && (
                <div style={{ display:'flex', gap:8, alignItems:'flex-start', background:'rgba(239,68,68,0.1)', border:'1px solid rgba(239,68,68,0.4)', borderRadius:8, padding:'10px 14px', color:'#ef4444', fontSize:13, marginBottom:12 }}>
                  <AlertTriangle size={14} style={{ marginTop:1, flexShrink:0 }} />
                  <span><strong>No Stop Loss set.</strong> Set one in MT5 before locking — your account is unprotected.</span>
                </div>
              )}

              {/* TP warning — soft */}
              {noTpWarning && !noSlWarning && (
                <div style={{ display:'flex', gap:8, alignItems:'flex-start', background:'rgba(245,158,11,0.1)', border:'1px solid rgba(245,158,11,0.3)', borderRadius:8, padding:'10px 14px', color:'#f59e0b', fontSize:13, marginBottom:12 }}>
                  <AlertTriangle size={14} style={{ marginTop:1, flexShrink:0 }} />
                  <span>No Take Profit set. You can still lock, but make sure you have a plan.</span>
                </div>
              )}
            </div>
          )}

          {/* Step 3 — user inputs */}
          {position && !noSlWarning && (
            <div className="card">
              {error && (
                <div style={{ background:'var(--danger-bg)', border:'1px solid var(--danger)', borderRadius:8, padding:'10px 14px', marginBottom:16, color:'var(--danger)', fontSize:13 }}>
                  {error}
                </div>
              )}

              <div className="form-grid">
                <div className="form-group full-width">
                  <label>Price alert (optional)</label>
                  <select value={priceAlertMode} onChange={e => {
                    const mode = e.target.value as PriceAlertMode
                    setPriceAlertMode(mode)
                    setPriceAlertValues(mode === 'none' ? [] : current => current.length ? current : [''])
                  }}>
                    <option value="none">No alert</option>
                    <option value="price">Custom price level</option>
                    <option value="points">Favorable points from entry</option>
                  </select>
                  {priceAlertMode !== 'none' && (
                    <>
                      {priceAlertValues.map((value, index) => (
                        <div key={index}>
                          <div style={{ display:'flex', gap:8 }}>
                            <input
                              type="number"
                              min={priceAlertMode === 'points' ? 1 : 0}
                              step={priceAlertMode === 'points' ? 1 : position.pointSize ?? 'any'}
                              value={value}
                              onChange={e => setPriceAlertValues(values =>
                                values.map((current, i) => i === index ? e.target.value : current))}
                              placeholder={priceAlertMode === 'points' ? 'MT5 points' : 'Price'}
                            />
                            {priceAlertValues.length > 1 && (
                              <button type="button" className="btn btn-ghost"
                                onClick={() => setPriceAlertValues(values => values.filter((_, i) => i !== index))}
                                aria-label={`Remove alert target ${index + 1}`} style={{ padding: '8px 12px' }}>
                                <X size={14} />
                              </button>
                            )}
                          </div>
                          {priceAlertTargets[index] && (
                            <span style={{ fontSize:11, color:'var(--text-muted)' }}>
                              Target price: {priceAlertTargets[index]?.target}
                            </span>
                          )}
                        </div>
                      ))}
                      <button type="button" className="btn btn-ghost"
                        onClick={() => setPriceAlertValues(values => [...values, ''])}
                        style={{ justifyContent:'center' }}>
                        <Plus size={14} /> Add another target
                      </button>
                      <span style={{ fontSize:11, color:'var(--text-muted)' }}>
                        {priceAlertMode === 'points' && !position.pointSize
                          ? 'MT5 point size is unavailable for this symbol.'
                          : priceAlertMode === 'points'
                            ? 'Enter each favorable distance from entry in MT5 points.'
                            : 'Enter each price level that should trigger an alert.'}
                      </span>
                    </>
                  )}
                  <span style={{ fontSize:11, color:'var(--text-muted)' }}>
                    The widget will change color and beep when BiQuote reaches the target. Its quote may differ from your MT5 broker's price.
                  </span>
                </div>
                <div className="form-group full-width">
                  <label>Auto-unlock at (optional)</label>
                  <input type="datetime-local" value={scheduledUnlockAt} onChange={e => setScheduledUnlockAt(e.target.value)} />
                  <span style={{ fontSize:11, color:'var(--text-muted)' }}>Leave blank for manual unlock only.</span>
                </div>
                <div className="form-group full-width">
                  <label>Trade plan / notes</label>
                  <textarea placeholder="Why are you in this trade? What's the setup? Where do you expect price to go?"
                    value={notes} onChange={e => setNotes(e.target.value)} />
                </div>
              </div>

              <button className="btn btn-primary" onClick={() => handleLock()} disabled={locking}
                style={{ width:'100%', justifyContent:'center', padding:'14px', marginTop:20, fontSize:15 }}>
                <Lock size={18} />
                {locking ? 'Activating...' : 'Activate Lock Mode'}
              </button>
            </div>
          )}

          {/* CTA if no position fetched yet */}
          {!position && !fetchError && multiPositions.length === 0 && (
            <div style={{ textAlign:'center', color:'var(--text-muted)', fontSize:14, padding:'40px 0' }}>
              Click <strong style={{ color:'var(--text-secondary)' }}>Fetch from MT5</strong> to import your open position,<br />
              or the app will notify you automatically when a new trade is placed.
            </div>
          )}
        </>
      )}

      <style>{`
        @keyframes slideIn { from { opacity:0; transform:translateY(-10px) } to { opacity:1; transform:translateY(0) } }
        @keyframes spin    { to   { transform: rotate(360deg) } }
      `}</style>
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

function ReadOnlyStat({ label, value, color }: { label: string; value: string | number; color?: string }) {
  return (
    <div style={{ background:'var(--bg-primary)', borderRadius:8, padding:'10px 12px', border:'1px solid var(--border)' }}>
      <div style={{ fontSize:10, color:'var(--text-muted)', fontWeight:600, textTransform:'uppercase', letterSpacing:'0.05em', marginBottom:3 }}>{label}</div>
      <div style={{ fontSize:16, fontWeight:700, color: color ?? 'var(--text-primary)' }}>{value}</div>
    </div>
  )
}
