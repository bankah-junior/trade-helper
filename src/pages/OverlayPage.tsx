import React, { useState, useEffect } from 'react'
import { Lock, Settings2, X, CheckCircle2, AlertTriangle } from 'lucide-react'
import type { Trade } from '../../electron/types'
import { formatDuration } from '../utils'
import { useWindowTheme } from '../hooks/useTheme'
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
  useWindowTheme()
  const [trade, setTrade]   = useState<Trade | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [quote]             = useState(() => QUOTES[Math.floor(Math.random() * QUOTES.length)])
  const [step, setStep]     = useState<Step>('idle')

  const [manageAction, setManageAction]   = useState('')
  const [managingError, setManagingError] = useState('')
  const [closeNote, setCloseNote]         = useState('')
  const [countdown, setCountdown]         = useState(0)
  const [outcome, setOutcome]             = useState<'win'|'loss'|'breakeven'|'unknown'>('unknown')
  const [pnl, setPnl]                     = useState('')
  const [reflection, setReflection]       = useState('')
  const [autoCloseReason, setAutoCloseReason] = useState('')
  const [autoCloseProfit, setAutoCloseProfit] = useState<number | null>(null)

  useEffect(() => {
    document.body.setAttribute('data-window', 'overlay')
    return () => document.body.removeAttribute('data-window')
  }, [])

  useEffect(() => {
    window.api.getActiveTrade().then(setTrade)
    const offCountdown = window.api.onCountdownTick(s => setCountdown(s))
    const offAutoClose = window.api.onAutoClose(({ reason, profit }) => {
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
    if (!result.success) { setManagingError(result.error ?? 'Could not start management.'); return }
    setStep('idle'); setManageAction('')
  }

  async function confirmClose() {
    if (!trade || closeNote.trim().length < 20) return
    setStep('countdown')
    await window.api.lockRelease(trade.id, 'manual_close', closeNote)
    setStep('journal')
  }

  async function submitJournal() {
    if (!trade) return
    await window.api.saveJournal({
      id: `${trade.id}-journal`, tradeId: trade.id,
      outcome, pnl: pnl ? Number(pnl) : null, reflection, createdAt: Date.now(),
    })
  }

  if (!trade) return (
    <div className="ov-root ov-connecting">
      <Lock size={40} color="#3b82f6" />
      <span>Connecting...</span>
    </div>
  )

  return (
    <div className="ov-root">

      {/* ══ IDLE ══════════════════════════════════════════════════════════════ */}
      {step === 'idle' && (
        <div className="ov-idle">

          {/* Top strip */}
          <div className="ov-topbar">
            <div className="ov-topbar-left">
              <span className="ov-pulse" />
              <span className="ov-topbar-label">LOCKED</span>
            </div>
            <div className="ov-topbar-right">{formatDuration(elapsed)}</div>
          </div>

          {/* Centre hero */}
          <div className="ov-hero">
            <div className="ov-lock-ring">
              <Lock size={36} color="#3b82f6" strokeWidth={1.5} />
            </div>

            <div className="ov-trade-identity">
              <span className="ov-symbol">{trade.symbol}</span>
              <span className={`ov-direction ov-direction--${trade.direction.toLowerCase()}`}>
                {trade.direction}
              </span>
            </div>

            <p className="ov-quote">"{quote}"</p>

            {trade.notes && (
              <div className="ov-plan">
                <span className="ov-plan-label">Your plan</span>
                <span className="ov-plan-text">{trade.notes}</span>
              </div>
            )}
          </div>

          {/* Bottom action strip */}
          <div className="ov-bottombar">
            <button className="ov-btn ov-btn--manage" onClick={() => setStep('manage')}>
              <Settings2 size={14} /> Manage Position
            </button>
            <button className="ov-btn ov-btn--close" onClick={() => setStep('close')}>
              <X size={14} /> Close Trade
            </button>
          </div>
        </div>
      )}

      {/* ══ MANAGE ═════════════════════════════════════════════════════════════ */}
      {step === 'manage' && (
        <div className="ov-modal-wrap">
          <div className="ov-modal">
            <h2 className="ov-modal-title">Position Management</h2>
            <p className="ov-modal-sub">
              MT5 unlocks for <strong>30 seconds</strong>. The overlay closes and a timer appears in the corner. It re-locks when time is up.
            </p>

            {managingError && (
              <div className="ov-error">{managingError}</div>
            )}

            <div className="ov-manage-options">
              {[
                { value: 'breakeven',     emoji: '⚖️', label: 'Move to Breakeven',  desc: 'Lock in a risk-free trade' },
                { value: 'trail_stop',    emoji: '📐', label: 'Adjust Trail Stop',   desc: 'Follow price with your SL' },
                { value: 'partial_close', emoji: '✂️', label: 'Partial Close',       desc: 'Take profit, let the rest run' },
              ].map(o => (
                <button key={o.value}
                  className={`ov-manage-opt${manageAction === o.value ? ' selected' : ''}`}
                  onClick={() => { setManageAction(o.value); setManagingError('') }}>
                  <span className="ov-manage-opt-emoji">{o.emoji}</span>
                  <span className="ov-manage-opt-body">
                    <span className="ov-manage-opt-label">{o.label}</span>
                    <span className="ov-manage-opt-desc">{o.desc}</span>
                  </span>
                </button>
              ))}
            </div>

            <div className="ov-modal-actions">
              <button className="ov-btn ov-btn--ghost" onClick={() => { setStep('idle'); setManageAction(''); setManagingError('') }}>
                Cancel
              </button>
              <button className={`ov-btn ov-btn--primary${!manageAction ? ' disabled' : ''}`}
                onClick={startManagement} disabled={!manageAction}>
                Unlock MT5
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══ CLOSE ══════════════════════════════════════════════════════════════ */}
      {step === 'close' && (
        <div className="ov-modal-wrap">
          <div className="ov-modal">
            <h2 className="ov-modal-title">Close the Trade</h2>
            <p className="ov-modal-sub">Write your reason. No reason, no exit.</p>

            <label className="ov-field-label">Why are you closing? *</label>
            <textarea className="ov-textarea"
              placeholder="e.g. Setup invalidated — price broke key structure level. Not fear-based."
              value={closeNote} onChange={e => setCloseNote(e.target.value)} />

            {closeNote.trim().length > 0 && closeNote.trim().length < 20 && (
              <p className="ov-hint-warn">Be more specific — at least 20 characters.</p>
            )}

            <div className="ov-modal-actions">
              <button className="ov-btn ov-btn--ghost" onClick={() => { setStep('idle'); setCloseNote('') }}>
                Cancel
              </button>
              <button className={`ov-btn ov-btn--danger${closeNote.trim().length < 20 ? ' disabled' : ''}`}
                onClick={confirmClose} disabled={closeNote.trim().length < 20}>
                Confirm Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══ COUNTDOWN ══════════════════════════════════════════════════════════ */}
      {step === 'countdown' && (
        <div className="ov-modal-wrap">
          <div className="ov-modal" style={{ textAlign: 'center' }}>
            <div className="ov-countdown">{countdown}</div>
            <h2 className="ov-modal-title">Cooling off period</h2>
            <p className="ov-modal-sub">Last chance to reconsider.</p>
          </div>
        </div>
      )}

      {/* ══ AUTO-CLOSED ════════════════════════════════════════════════════════ */}
      {step === 'auto-closed' && (
        <div className="ov-modal-wrap">
          <div className="ov-modal" style={{ textAlign: 'center' }}>
            <CheckCircle2 size={56}
              color={autoCloseReason === 'tp_hit' ? '#22c55e' : '#ef4444'}
              style={{ margin: '0 auto 20px' }} />
            <h2 className="ov-modal-title" style={{ color: autoCloseReason === 'tp_hit' ? '#22c55e' : '#ef4444' }}>
              {autoCloseReason === 'tp_hit' ? '🎯 Take Profit Hit!' : '🛑 Stop Loss Hit'}
            </h2>
            <p className="ov-modal-sub" style={{ marginBottom: 8 }}>
              {autoCloseReason === 'tp_hit'
                ? "You let the trade run to its target. That's discipline."
                : 'Your risk was managed. The stop did its job.'}
            </p>
            {autoCloseProfit !== null && (
              <div className="ov-auto-pnl" style={{ color: autoCloseProfit >= 0 ? '#22c55e' : '#ef4444' }}>
                {autoCloseProfit >= 0 ? '+' : ''}{autoCloseProfit.toFixed(2)}
              </div>
            )}
            <button className="ov-btn ov-btn--primary" style={{ marginTop: 24, width: '100%' }}
              onClick={() => setStep('journal')}>
              Journal this trade
            </button>
          </div>
        </div>
      )}

      {/* ══ JOURNAL ════════════════════════════════════════════════════════════ */}
      {step === 'journal' && (
        <div className="ov-modal-wrap">
          <div className="ov-modal">
            <h2 className="ov-modal-title">Quick Journal</h2>
            <p className="ov-modal-sub">30 seconds. Future you will thank you.</p>

            <label className="ov-field-label">Outcome</label>
            <div className="ov-outcome-row">
              {(['win','loss','breakeven','unknown'] as const).map(o => (
                <button key={o} onClick={() => setOutcome(o)}
                  className={`ov-outcome-btn ov-outcome-btn--${o}${outcome === o ? ' selected' : ''}`}>
                  {o.toUpperCase()}
                </button>
              ))}
            </div>

            <label className="ov-field-label" style={{ marginTop: 14 }}>P&amp;L (optional)</label>
            <input type="number" className="ov-input" placeholder="e.g. 45.20"
              value={pnl} onChange={e => setPnl(e.target.value)} />

            <label className="ov-field-label" style={{ marginTop: 14 }}>Reflection</label>
            <textarea className="ov-textarea" placeholder="What did you learn? Did you follow your plan?"
              value={reflection} onChange={e => setReflection(e.target.value)} />

            <button className="ov-btn ov-btn--primary" style={{ marginTop: 20, width: '100%' }}
              onClick={submitJournal}>
              Save &amp; Close
            </button>
          </div>
        </div>
      )}

    </div>
  )
}
