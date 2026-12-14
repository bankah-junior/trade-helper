import React, { useState, useEffect } from 'react'
import { Lock, AlertTriangle, Settings2, X, CheckCircle2 } from 'lucide-react'
import type { Trade } from '../../electron/types'
import { formatDuration } from '../utils'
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

type Step = 'idle' | 'manage' | 'close' | 'countdown' | 'journal' | 'auto-closed'

export default function OverlayPage() {
  const [trade, setTrade]     = useState<Trade | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [quote]               = useState(() => QUOTES[Math.floor(Math.random() * QUOTES.length)])

  const [step, setStep] = useState<Step>('idle')

  // Management
  const [manageAction, setManageAction]   = useState('')
  const [managingError, setManagingError] = useState('')

  // Close trade
  const [closeNote, setCloseNote]     = useState('')
  const [countdown, setCountdown]     = useState(0)

  // Journal
  const [outcome, setOutcome]     = useState<'win'|'loss'|'breakeven'|'unknown'>('unknown')
  const [pnl, setPnl]             = useState('')
  const [reflection, setReflection] = useState('')

  // Auto-close
  const [autoCloseReason, setAutoCloseReason] = useState('')
  const [autoCloseProfit, setAutoCloseProfit] = useState<number | null>(null)

  useEffect(() => {
    // Mark body so scoped CSS activates only in this window
    document.body.setAttribute('data-window', 'overlay')
    return () => document.body.removeAttribute('data-window')
  }, [])

  useEffect(() => {
    window.api.getActiveTrade().then(setTrade)

    const offCountdown  = window.api.onCountdownTick(s => setCountdown(s))
    const offAutoClose  = window.api.onAutoClose(({ reason, profit }) => {
      setAutoCloseReason(reason)
      setAutoCloseProfit(profit)
      setStep('auto-closed')
    })
    return () => { offCountdown(); offAutoClose() }
  }, [])

  useEffect(() => {
    if (!trade) return
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - trade.lockedAt) / 1000)), 1000)
    return () => clearInterval(t)
  }, [trade])

  async function startManagement() {
    if (!manageAction) return
    setManagingError('')
    const result = await window.api.managementStart(manageAction)
    if (!result.success) {
      setManagingError(result.error ?? 'Could not start management.')
      return
    }
    // Overlay will be destroyed and recreated by main process
    // Nothing else to do here — the timer window handles the countdown
    setStep('idle')
    setManageAction('')
  }

  async function confirmClose() {
    if (!trade || !closeNote.trim()) return
    setStep('countdown')
    await window.api.lockRelease(trade.id, 'manual_close', closeNote)
    setStep('journal')
  }

  async function submitJournal() {
    if (!trade) return
    await window.api.saveJournal({
      id: `${trade.id}-journal`, tradeId: trade.id,
      outcome, pnl: pnl ? Number(pnl) : null,
      reflection, createdAt: Date.now(),
    })
  }

  if (!trade) return (
    <div className="overlay">
      <Lock size={48} color="#3b82f6" />
      <p style={{ marginTop: 16, color: '#94a3b8' }}>Connecting...</p>
    </div>
  )

  return (
    <div className="overlay">

      {/* ── IDLE ── */}
      {step === 'idle' && (
        <div className="overlay-idle">
          <div className="overlay-lock-badge"><Lock size={32} color="#3b82f6" /></div>
          <h1 className="overlay-title">TRADE IS RUNNING</h1>
          <div className="overlay-symbol">
            <span className="symbol-name">{trade.symbol}</span>
            <span className={`direction-badge ${trade.direction.toLowerCase()}`}>{trade.direction}</span>
          </div>
          <p className="overlay-quote">"{quote}"</p>
          <div className="overlay-timer">{formatDuration(elapsed)}</div>
          {trade.notes && (
            <div className="overlay-plan"><strong>Your plan: </strong>{trade.notes}</div>
          )}
          <div className="overlay-actions">
            <button className="action-btn manage-btn" onClick={() => setStep('manage')}>
              <Settings2 size={15} />
              Manage Position
            </button>
            <button className="action-btn close-btn" onClick={() => setStep('close')}>
              <X size={15} />
              Close Trade
            </button>
          </div>
        </div>
      )}

      {/* ── MANAGE — pick action ── */}
      {step === 'manage' && (
        <div className="unlock-modal">
          <h2>Position Management</h2>
          <p style={{ color:'#94a3b8', fontSize:14, marginBottom:20 }}>
            MT5 unlocks for <strong style={{ color:'#f1f5f9' }}>30 seconds</strong> so you can adjust. The overlay closes and a timer appears in the corner. It re-locks when time is up.
          </p>

          {managingError && (
            <div style={{ display:'flex', gap:8, background:'rgba(239,68,68,0.1)', border:'1px solid rgba(239,68,68,0.3)', borderRadius:8, padding:'10px 14px', color:'#ef4444', fontSize:13, marginBottom:16 }}>
              {managingError}
            </div>
          )}

          {[
            { value: 'breakeven',     label: '⚖️  Move SL to Breakeven',  desc: 'Lock in a risk-free trade' },
            { value: 'trail_stop',    label: '📐 Adjust Trail Stop',       desc: 'Follow price with your SL' },
            { value: 'partial_close', label: '✂️  Partial Close',          desc: 'Take some profit, let the rest run' },
          ].map(o => (
            <button key={o.value}
              className={`reason-btn${manageAction === o.value ? ' selected' : ''}`}
              onClick={() => { setManageAction(o.value); setManagingError('') }}>
              <span style={{ display:'block', fontWeight:700 }}>{o.label}</span>
              <span style={{ display:'block', fontSize:12, color:'#64748b', marginTop:2 }}>{o.desc}</span>
            </button>
          ))}

          <div style={{ display:'flex', gap:12, marginTop:20 }}>
            <button className="btn-cancel" onClick={() => { setStep('idle'); setManageAction(''); setManagingError('') }}>
              Cancel
            </button>
            <button
              className={`btn-confirm${!manageAction ? ' disabled' : ''}`}
              onClick={startManagement}
              disabled={!manageAction}>
              Unlock MT5
            </button>
          </div>
        </div>
      )}

      {/* ── CLOSE — mandatory reason ── */}
      {step === 'close' && (
        <div className="unlock-modal">
          <h2>Close the Trade</h2>
          <p style={{ color:'#94a3b8', fontSize:14, marginBottom:20 }}>
            You must write your reason. No reason, no exit.
          </p>

          <label style={{ display:'block', marginBottom:6, color:'#94a3b8', fontSize:12, fontWeight:600, textTransform:'uppercase' }}>
            Why are you closing this trade? *
          </label>
          <textarea
            className="unlock-textarea"
            placeholder="e.g. Setup invalidated — price broke key structure level. Not fear-based."
            value={closeNote}
            onChange={e => setCloseNote(e.target.value)}
            style={{ minHeight: 100 }}
          />

          {closeNote.trim().length > 0 && closeNote.trim().length < 20 && (
            <p style={{ color:'#f59e0b', fontSize:12, marginTop:6 }}>
              Be more specific — at least 20 characters.
            </p>
          )}

          <div style={{ display:'flex', gap:12, marginTop:20 }}>
            <button className="btn-cancel" onClick={() => { setStep('idle'); setCloseNote('') }}>
              Cancel — stay in trade
            </button>
            <button
              className={`btn-confirm${closeNote.trim().length < 20 ? ' disabled' : ''}`}
              onClick={confirmClose}
              disabled={closeNote.trim().length < 20}>
              Confirm Close
            </button>
          </div>
        </div>
      )}

      {/* ── COUNTDOWN (close) ── */}
      {step === 'countdown' && (
        <div className="unlock-modal" style={{ textAlign:'center' }}>
          <div className="countdown-circle">{countdown}</div>
          <h2>Cooling off period</h2>
          <p style={{ color:'#94a3b8', marginTop:8 }}>Last chance to reconsider.</p>
        </div>
      )}

      {/* ── AUTO-CLOSED ── */}
      {step === 'auto-closed' && (
        <div className="unlock-modal" style={{ textAlign:'center' }}>
          <CheckCircle2 size={52} color={autoCloseReason === 'tp_hit' ? '#22c55e' : '#ef4444'} style={{ margin:'0 auto 20px' }} />
          <h2 style={{ color: autoCloseReason === 'tp_hit' ? '#22c55e' : '#ef4444' }}>
            {autoCloseReason === 'tp_hit' ? '🎯 Take Profit Hit!' : '🛑 Stop Loss Hit'}
          </h2>
          <p style={{ color:'#94a3b8', marginTop:8, marginBottom:4 }}>
            {autoCloseReason === 'tp_hit'
              ? 'You let the trade run to its target. That\'s discipline.'
              : 'Your risk was managed. The stop did its job.'}
          </p>
          {autoCloseProfit !== null && (
            <p style={{ fontSize:28, fontWeight:800, color: autoCloseProfit >= 0 ? '#22c55e' : '#ef4444', margin:'16px 0' }}>
              {autoCloseProfit >= 0 ? '+' : ''}{autoCloseProfit.toFixed(2)}
            </p>
          )}
          <button className="btn-confirm" style={{ marginTop:8 }} onClick={() => setStep('journal')}>
            Journal this trade
          </button>
        </div>
      )}

      {/* ── JOURNAL ── */}
      {step === 'journal' && (
        <div className="unlock-modal">
          <h2>Quick Journal</h2>
          <p style={{ color:'#94a3b8', marginBottom:20, fontSize:14 }}>30 seconds. Future you will thank you.</p>

          <div style={{ marginBottom:16 }}>
            <label style={{ display:'block', marginBottom:8, color:'#94a3b8', fontSize:12, fontWeight:600, textTransform:'uppercase' }}>Outcome</label>
            <div style={{ display:'flex', gap:8 }}>
              {(['win','loss','breakeven','unknown'] as const).map(o => (
                <button key={o} onClick={() => setOutcome(o)} style={{
                  flex:1, padding:'10px 6px', borderRadius:8, border:'none',
                  fontWeight:700, fontSize:12, cursor:'pointer',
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
