import React, { useState, useEffect, useCallback } from 'react'
import { Lock, AlertTriangle, CheckCircle, XCircle, Clock } from 'lucide-react'
import type { Trade, UnlockReason } from '../../electron/types'
import { riskReward, formatDuration } from '../utils'
import './OverlayPage.css'

const QUOTES = [
  "The trend is your friend until the end.",
  "Cut your losses short, let your profits run.",
  "Plan the trade, trade the plan.",
  "Patience is the most important discipline a trader can learn.",
  "The market rewards those who can wait.",
  "Your setup was valid when you entered. Trust it.",
  "Emotions are the enemy of execution.",
  "One bad exit can cost more than one bad entry.",
  "Discipline separates professionals from gamblers.",
  "You defined the risk. Now let the market do its job.",
]

export default function OverlayPage() {
  const [trade, setTrade] = useState<Trade | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [quote] = useState(() => QUOTES[Math.floor(Math.random() * QUOTES.length)])
  const [unlockStep, setUnlockStep] = useState<'idle' | 'choose' | 'reason' | 'countdown' | 'journal'>('idle')
  const [unlockReason, setUnlockReason] = useState<UnlockReason | ''>('')
  const [unlockNote, setUnlockNote] = useState('')
  const [countdown, setCountdown] = useState(0)
  const [outcome, setOutcome] = useState<'win' | 'loss' | 'breakeven' | 'unknown'>('unknown')
  const [pnl, setPnl] = useState('')
  const [reflection, setReflection] = useState('')
  const [releasing, setReleasing] = useState(false)

  useEffect(() => {
    window.api.getActiveTrade().then(setTrade)

    const off = window.api.onCountdownTick((s) => setCountdown(s))
    return off
  }, [])

  useEffect(() => {
    if (!trade) return
    const interval = setInterval(() => {
      setElapsed(Math.floor((Date.now() - trade.lockedAt) / 1000))
    }, 1000)
    return () => clearInterval(interval)
  }, [trade])

  async function handleUnlockRequest() {
    setUnlockStep('choose')
  }

  async function proceedWithUnlock() {
    if (!trade || !unlockReason || !unlockNote.trim()) return
    setReleasing(true)
    setUnlockStep('countdown')
    // This call blocks in main process for the countdown duration
    await window.api.lockRelease(trade.id, unlockReason, unlockNote)
    setUnlockStep('journal')
    setReleasing(false)
  }

  async function submitJournal() {
    if (!trade) return
    await window.api.saveJournal({
      id: `${trade.id}-journal`,
      tradeId: trade.id,
      outcome,
      pnl: pnl ? Number(pnl) : null,
      reflection,
      createdAt: Date.now(),
    })
    // Main process will show main window; overlay will be destroyed
  }

  if (!trade) {
    return (
      <div className="overlay">
        <Lock size={48} color="#3b82f6" />
        <p style={{ marginTop: 16, color: '#94a3b8' }}>Loading trade...</p>
      </div>
    )
  }

  const rr = riskReward(trade.entryPrice, trade.stopLoss, trade.takeProfit)

  return (
    <div className="overlay">
      {unlockStep === 'idle' && (
        <>
          <div className="overlay-header">
            <Lock size={32} color="#3b82f6" />
            <h1>TRADE IS RUNNING</h1>
            <p className="overlay-quote">"{quote}"</p>
          </div>

          <div className="overlay-trade-card">
            <div className="trade-symbol">
              {trade.symbol}
              <span className={`direction-pill ${trade.direction.toLowerCase()}`}>{trade.direction}</span>
            </div>
            <div className="trade-stats">
              <StatBox label="Entry" value={trade.entryPrice} />
              <StatBox label="Stop Loss" value={trade.stopLoss} color="#ef4444" />
              <StatBox label="Take Profit" value={trade.takeProfit} color="#22c55e" />
              <StatBox label="Lot Size" value={trade.lotSize} />
              <StatBox label="Timeframe" value={trade.timeframe} />
              <StatBox label="R:R" value={`1:${rr}`} color="#f59e0b" />
            </div>

            {trade.notes && (
              <div className="trade-plan">
                <strong>Your Plan:</strong> {trade.notes}
              </div>
            )}

            <div className="time-in-trade">
              <Clock size={14} />
              In trade: {formatDuration(elapsed)}
            </div>
          </div>

          <div className="overlay-reminder">
            <p>MT5 is blocked. Stay away from the charts.</p>
            <p>You defined your risk. The setup is in play. <strong>Let it run.</strong></p>
          </div>

          <button className="unlock-btn" onClick={handleUnlockRequest}>
            <AlertTriangle size={16} />
            Request Unlock
          </button>
        </>
      )}

      {unlockStep === 'choose' && (
        <div className="unlock-modal">
          <h2>Why are you unlocking?</h2>
          <p style={{ color: '#94a3b8', marginBottom: 20 }}>Be honest with yourself.</p>

          {([
            { value: 'tp_hit', label: '✅ Take profit hit', safe: true },
            { value: 'sl_hit', label: '🛑 Stop loss hit', safe: true },
            { value: 'manual_planned', label: '📋 Planned early exit (risk management)', safe: true },
            { value: 'manual_discipline_break', label: '😰 I\'m scared / being emotional', safe: false },
          ] as { value: UnlockReason; label: string; safe: boolean }[]).map(opt => (
            <button
              key={opt.value}
              className={`reason-btn ${unlockReason === opt.value ? 'selected' : ''} ${!opt.safe ? 'dangerous' : ''}`}
              onClick={() => setUnlockReason(opt.value)}
            >
              {opt.label}
            </button>
          ))}

          {unlockReason === 'manual_discipline_break' && (
            <div className="discipline-warning">
              <AlertTriangle size={18} />
              <span>This will be logged as a <strong>discipline break</strong>. Are you sure this isn't fear talking?</span>
            </div>
          )}

          <div style={{ marginTop: 16 }}>
            <label style={{ display: 'block', marginBottom: 6, color: '#94a3b8', fontSize: 12, fontWeight: 600, textTransform: 'uppercase' }}>
              Explain your decision *
            </label>
            <textarea
              className="unlock-textarea"
              placeholder="Write your reasoning here — this goes in your journal..."
              value={unlockNote}
              onChange={e => setUnlockNote(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: 12, marginTop: 20 }}>
            <button className="btn-cancel" onClick={() => { setUnlockStep('idle'); setUnlockReason(''); setUnlockNote('') }}>
              Cancel — stay locked
            </button>
            <button
              className={`btn-confirm ${!unlockReason || !unlockNote.trim() ? 'disabled' : ''}`}
              onClick={proceedWithUnlock}
              disabled={!unlockReason || !unlockNote.trim() || releasing}
            >
              Confirm Unlock
            </button>
          </div>
        </div>
      )}

      {unlockStep === 'countdown' && (
        <div className="unlock-modal" style={{ textAlign: 'center' }}>
          <div className="countdown-circle">
            <span>{countdown}</span>
          </div>
          <h2>Cooling off period</h2>
          <p style={{ color: '#94a3b8' }}>Wait for the timer. Use this time to reconsider.</p>
          {unlockReason === 'manual_discipline_break' && (
            <p style={{ color: '#f59e0b', marginTop: 16, fontWeight: 600 }}>
              Your trade is still running. Is this really the right move?
            </p>
          )}
        </div>
      )}

      {unlockStep === 'journal' && (
        <div className="unlock-modal">
          <h2>Trade Journal</h2>
          <p style={{ color: '#94a3b8', marginBottom: 20 }}>Quick reflection before you go.</p>

          <div style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', marginBottom: 8, color: '#94a3b8', fontSize: 12, fontWeight: 600, textTransform: 'uppercase' }}>Outcome</label>
            <div style={{ display: 'flex', gap: 8 }}>
              {(['win','loss','breakeven','unknown'] as const).map(o => (
                <button key={o} onClick={() => setOutcome(o)} style={{
                  flex: 1, padding: '10px 8px', borderRadius: 8, border: 'none', fontWeight: 700, fontSize: 12, cursor: 'pointer',
                  background: outcome === o ? (o === 'win' ? '#22c55e' : o === 'loss' ? '#ef4444' : '#f59e0b') : 'var(--bg-input)',
                  color: outcome === o ? 'white' : '#94a3b8',
                }}>
                  {o.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', marginBottom: 6, color: '#94a3b8', fontSize: 12, fontWeight: 600, textTransform: 'uppercase' }}>P&L (optional)</label>
            <input type="number" className="unlock-input" placeholder="e.g. 45.20" value={pnl} onChange={e => setPnl(e.target.value)} />
          </div>

          <div style={{ marginBottom: 20 }}>
            <label style={{ display: 'block', marginBottom: 6, color: '#94a3b8', fontSize: 12, fontWeight: 600, textTransform: 'uppercase' }}>Reflection</label>
            <textarea className="unlock-textarea" placeholder="What did you learn? Did you follow the plan?" value={reflection} onChange={e => setReflection(e.target.value)} />
          </div>

          <button className="btn-confirm" style={{ width: '100%' }} onClick={submitJournal}>
            Save Journal & Close
          </button>
        </div>
      )}
    </div>
  )
}

function StatBox({ label, value, color }: { label: string; value: string | number; color?: string }) {
  return (
    <div className="stat-box">
      <div className="stat-label">{label}</div>
      <div className="stat-value" style={{ color: color ?? '#f1f5f9' }}>{value}</div>
    </div>
  )
}

