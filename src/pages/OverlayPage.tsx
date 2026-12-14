import React, { useState, useEffect, useRef } from 'react'
import { Lock, AlertTriangle, Clock, TrendingUp, TrendingDown } from 'lucide-react'
import type { Trade, Mt5Tick } from '../../electron/types'
import { riskReward, formatDuration } from '../utils'
import './OverlayPage.css'

const QUOTES = [
  "Plan the trade, trade the plan.",
  "The market rewards those who can wait.",
  "Your setup was valid when you entered. Trust it.",
  "Emotions are the enemy of execution.",
  "One bad exit costs more than one bad entry.",
  "Discipline separates professionals from gamblers.",
  "You defined the risk. Let the market do its job.",
  "Cut losses short, let profits run.",
  "Patience is the most important trading skill.",
  "The trend is your friend until the end.",
]

export default function OverlayPage() {
  const [trade, setTrade] = useState<Trade | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [quote] = useState(() => QUOTES[Math.floor(Math.random() * QUOTES.length)])

  // Live price state
  const [currentPrice, setCurrentPrice] = useState<number | null>(null)
  const [livePnl, setLivePnl] = useState<number | null>(null)
  const [prevPrice, setPrevPrice] = useState<number | null>(null)
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // Unlock flow
  const [step, setStep] = useState<'idle'|'choose'|'countdown'|'journal'>('idle')
  const [unlockReason, setUnlockReason] = useState('')
  const [unlockNote, setUnlockNote] = useState('')
  const [countdown, setCountdown] = useState(0)
  const [outcome, setOutcome] = useState<'win'|'loss'|'breakeven'|'unknown'>('unknown')
  const [pnl, setPnl] = useState('')
  const [reflection, setReflection] = useState('')

  useEffect(() => {
    window.api.getActiveTrade().then(t => {
      setTrade(t)
      if (t) startTicker(t.symbol)
    })
    const off = window.api.onCountdownTick(s => setCountdown(s))
    return () => { off(); stopTicker() }
  }, [])

  useEffect(() => {
    if (!trade) return
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - trade.lockedAt) / 1000)), 1000)
    return () => clearInterval(t)
  }, [trade])

  function startTicker(symbol: string) {
    stopTicker()
    // Fetch immediately, then every 3 seconds
    fetchTick(symbol)
    tickRef.current = setInterval(() => fetchTick(symbol), 3000)
  }

  function stopTicker() {
    if (tickRef.current) { clearInterval(tickRef.current); tickRef.current = null }
  }

  async function fetchTick(symbol: string) {
    const result = await window.api.mt5FetchTick(symbol)
    if ('error' in result) return
    const tick = result as Mt5Tick
    // For BUY use bid (closing price), for SELL use ask
    setCurrentPrice(prev => {
      setPrevPrice(prev)
      return tick.bid // we'll handle BUY/SELL in the component
    })
    if (tick.profit !== null) setLivePnl(tick.profit)
  }

  async function proceedUnlock() {
    if (!trade || !unlockReason || !unlockNote.trim()) return
    setStep('countdown')
    await window.api.lockRelease(trade.id, unlockReason, unlockNote)
    setStep('journal')
    stopTicker()
  }

  async function submitJournal() {
    if (!trade) return
    await window.api.saveJournal({
      id: `${trade.id}-journal`, tradeId: trade.id,
      outcome, pnl: pnl ? Number(pnl) : null, reflection, createdAt: Date.now(),
    })
  }

  if (!trade) return (
    <div className="overlay">
      <Lock size={48} color="#3b82f6" />
      <p style={{ marginTop:16, color:'#94a3b8' }}>Connecting...</p>
    </div>
  )

  const rr = riskReward(trade.entryPrice, trade.stopLoss, trade.takeProfit)
  const price = currentPrice !== null
    ? (trade.direction === 'BUY' ? currentPrice : currentPrice)
    : null
  const priceUp = prevPrice !== null && currentPrice !== null && currentPrice > prevPrice

  return (
    <div className="overlay">
      {step === 'idle' && (
        <>
          <div className="overlay-header">
            <div className="overlay-lock-icon"><Lock size={28} color="#3b82f6" /></div>
            <h1>STAY OUT OF THE TRADE</h1>
            <p className="overlay-quote">"{quote}"</p>
          </div>

          <div className="overlay-body">
            {/* Price Ladder with live price */}
            <PriceLadder trade={trade} currentPrice={price} />

            {/* Right side: stats + live P&L */}
            <div className="overlay-right">
              <div className="overlay-meta">
                <MetaRow label="Symbol"    value={trade.symbol} />
                <MetaRow label="Direction" value={trade.direction}
                  valueColor={trade.direction==='BUY'?'#22c55e':'#ef4444'} />
                <MetaRow label="Lot Size"  value={String(trade.lotSize)} />
                <MetaRow label="R : R"     value={`1 : ${rr}`} valueColor="#f59e0b" />
                <MetaRow
                  label="Current Price"
                  value={price !== null ? String(price) : '—'}
                  valueColor={priceUp ? '#22c55e' : '#ef4444'}
                  icon={price !== null ? (priceUp ? <TrendingUp size={13}/> : <TrendingDown size={13}/>) : undefined}
                />
                <MetaRow
                  label="Live P&L"
                  value={livePnl !== null ? `${livePnl>=0?'+':''}${livePnl.toFixed(2)}` : '—'}
                  valueColor={livePnl !== null ? (livePnl>=0?'#22c55e':'#ef4444') : undefined}
                />
                <MetaRow
                  label="In trade"
                  value={formatDuration(elapsed)}
                  icon={<Clock size={12}/>}
                />
              </div>

              {trade.notes && (
                <div className="overlay-plan">
                  <span>Your plan: </span>{trade.notes}
                </div>
              )}
            </div>
          </div>

          <button className="unlock-btn" onClick={() => setStep('choose')}>
            <AlertTriangle size={14} /> Request Unlock
          </button>
        </>
      )}

      {step === 'choose' && (
        <div className="unlock-modal">
          <h2>Why are you unlocking?</h2>
          <p style={{ color:'#94a3b8', marginBottom:20, fontSize:14 }}>Be honest. This gets logged.</p>

          {[
            { value:'tp_hit',                 label:'✅ Take profit hit' },
            { value:'sl_hit',                 label:'🛑 Stop loss hit' },
            { value:'manual_planned',          label:'📋 Planned exit (risk management)' },
            { value:'manual_discipline_break', label:'😰 I\'m scared / being emotional' },
          ].map(o => (
            <button key={o.value}
              className={`reason-btn${unlockReason===o.value?' selected':''}${o.value==='manual_discipline_break'?' dangerous':''}`}
              onClick={() => setUnlockReason(o.value)}>
              {o.label}
            </button>
          ))}

          {unlockReason==='manual_discipline_break' && (
            <div className="discipline-warning">
              <AlertTriangle size={16}/>
              <span>This will be flagged as a <strong>discipline break</strong>. Is fear driving this?</span>
            </div>
          )}

          <div style={{ marginTop:16 }}>
            <label style={{ display:'block', marginBottom:6, color:'#94a3b8', fontSize:12, fontWeight:600, textTransform:'uppercase' }}>
              Explain your decision *
            </label>
            <textarea className="unlock-textarea" placeholder="Write your reasoning..."
              value={unlockNote} onChange={e => setUnlockNote(e.target.value)} />
          </div>

          <div style={{ display:'flex', gap:12, marginTop:20 }}>
            <button className="btn-cancel" onClick={() => { setStep('idle'); setUnlockReason(''); setUnlockNote('') }}>
              Cancel — stay locked
            </button>
            <button className={`btn-confirm${!unlockReason||!unlockNote.trim()?' disabled':''}`}
              onClick={proceedUnlock} disabled={!unlockReason||!unlockNote.trim()}>
              Confirm Unlock
            </button>
          </div>
        </div>
      )}

      {step==='countdown' && (
        <div className="unlock-modal" style={{ textAlign:'center' }}>
          <div className="countdown-circle">{countdown}</div>
          <h2>Cooling off period</h2>
          <p style={{ color:'#94a3b8', marginTop:8 }}>Use this time to reconsider.</p>
          {unlockReason==='manual_discipline_break' && (
            <p style={{ color:'#f59e0b', marginTop:16, fontWeight:600 }}>
              Your trade is still live. Is this really the right move?
            </p>
          )}
        </div>
      )}

      {step==='journal' && (
        <div className="unlock-modal">
          <h2>Quick Journal</h2>
          <p style={{ color:'#94a3b8', marginBottom:20, fontSize:14 }}>30 seconds. Future you will thank you.</p>

          <div style={{ marginBottom:16 }}>
            <label style={{ display:'block', marginBottom:8, color:'#94a3b8', fontSize:12, fontWeight:600, textTransform:'uppercase' }}>Outcome</label>
            <div style={{ display:'flex', gap:8 }}>
              {(['win','loss','breakeven','unknown'] as const).map(o => (
                <button key={o} onClick={() => setOutcome(o)} style={{
                  flex:1, padding:'10px 6px', borderRadius:8, border:'none', fontWeight:700, fontSize:12, cursor:'pointer',
                  background: outcome===o ? (o==='win'?'#22c55e':o==='loss'?'#ef4444':'#f59e0b') : 'var(--bg-input)',
                  color: outcome===o ? 'white' : '#94a3b8',
                }}>{o.toUpperCase()}</button>
              ))}
            </div>
          </div>

          <div style={{ marginBottom:16 }}>
            <label style={{ display:'block', marginBottom:6, color:'#94a3b8', fontSize:12, fontWeight:600, textTransform:'uppercase' }}>P&amp;L (optional)</label>
            <input type="number" className="unlock-input" placeholder="e.g. 45.20"
              value={pnl} onChange={e => setPnl(e.target.value)} />
          </div>

          <div style={{ marginBottom:20 }}>
            <label style={{ display:'block', marginBottom:6, color:'#94a3b8', fontSize:12, fontWeight:600, textTransform:'uppercase' }}>Reflection</label>
            <textarea className="unlock-textarea" placeholder="What did you learn? Did you follow your plan?"
              value={reflection} onChange={e => setReflection(e.target.value)} />
          </div>

          <button className="btn-confirm" style={{ width:'100%' }} onClick={submitJournal}>
            Save &amp; Close
          </button>
        </div>
      )}
    </div>
  )
}

// ── Price Ladder ──────────────────────────────────────────────────────────────

function PriceLadder({ trade, currentPrice }: { trade: Trade; currentPrice: number | null }) {
  const { entryPrice, stopLoss, takeProfit } = trade

  // Determine ladder bounds — include current price in range
  const prices = [stopLoss, entryPrice, takeProfit, currentPrice].filter(p => p !== null && p > 0) as number[]
  const minPrice = Math.min(...prices)
  const maxPrice = Math.max(...prices)
  const range = maxPrice - minPrice || 1

  // Add 10% padding top and bottom
  const pad = range * 0.1
  const low  = minPrice - pad
  const high = maxPrice + pad
  const totalRange = high - low

  const toPos = (price: number) => ((price - low) / totalRange) * 100

  const slPos    = toPos(stopLoss)
  const entryPos = toPos(entryPrice)
  const tpPos    = toPos(takeProfit)
  const curPos   = currentPrice ? toPos(currentPrice) : null

  const isBuy = trade.direction === 'BUY'

  // Profit zone: between entry and TP
  const profitLow  = Math.min(entryPos, tpPos)
  const profitHigh = Math.max(entryPos, tpPos)
  // Loss zone: between entry and SL
  const lossLow    = Math.min(entryPos, slPos)
  const lossHigh   = Math.max(entryPos, slPos)

  return (
    <div className="price-ladder">
      <div className="ladder-track">
        {/* Zones */}
        <div className="ladder-zone profit-zone" style={{ bottom:`${profitLow}%`, height:`${profitHigh-profitLow}%` }} />
        <div className="ladder-zone loss-zone"   style={{ bottom:`${lossLow}%`,   height:`${lossHigh-lossLow}%`     }} />

        {/* TP */}
        {takeProfit > 0 && <PriceLine pos={tpPos} label="TP"    price={takeProfit} color="#22c55e" side="right" />}
        {/* Entry */}
        <PriceLine pos={entryPos} label="Entry" price={entryPrice} color="#3b82f6"  side="left" bold />
        {/* SL */}
        {stopLoss > 0 && <PriceLine pos={slPos} label="SL"    price={stopLoss}  color="#ef4444" side="right" />}

        {/* Current price — animated */}
        {curPos !== null && (
          <div className="ladder-line current-price-line" style={{ bottom:`${curPos}%` }}>
            <div className="current-price-rule" />
            <div className="current-price-label">
              <span className="cur-dot" />
              {currentPrice}
            </div>
          </div>
        )}
      </div>

      <div className="ladder-legend">
        <span style={{ color:'#22c55e' }}>■ Profit zone</span>
        <span style={{ color:'#ef4444' }}>■ Loss zone</span>
        <span style={{ color:'#f1f5f9' }}>● Live price</span>
      </div>
    </div>
  )
}

function PriceLine({ pos, price, label, color, side, bold }:
  { pos: number; price: number; label: string; color: string; side:'left'|'right'; bold?: boolean }) {
  return (
    <div className="ladder-line" style={{ bottom:`${pos}%` }}>
      <div className="ladder-line-rule" style={{ background:color, opacity: bold?1:0.75 }} />
      <div className={`ladder-line-label ${side}`} style={{ color, fontWeight: bold?800:600 }}>
        <span className="ladder-label-name">{label}</span>
        <span className="ladder-label-price">{price}</span>
      </div>
    </div>
  )
}

function MetaRow({ label, value, valueColor, icon }: {
  label: string; value: string; valueColor?: string; icon?: React.ReactNode
}) {
  return (
    <div className="meta-row">
      <span>{label}</span>
      <strong style={{ color: valueColor ?? '#f1f5f9', display:'flex', alignItems:'center', gap:4 }}>
        {icon}{value}
      </strong>
    </div>
  )
}
