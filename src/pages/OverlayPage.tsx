import React, { useState, useEffect } from 'react'
import { Lock, Settings2, X } from 'lucide-react'
import type { AppSettings, PriceAlertEvent, Trade } from '../../electron/types'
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

type Step = 'idle' | 'manage' | 'close' | 'countdown'

export default function OverlayPage() {
  useWindowTheme()
  const [trade, setTrade]   = useState<Trade | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [quote]             = useState(() => QUOTES[Math.floor(Math.random() * QUOTES.length)])
  const [step, setStep]     = useState<Step>('idle')

  const [settings, setSettings]           = useState<AppSettings | null>(null)
  const [priceAlerts, setPriceAlerts]     = useState<PriceAlertEvent[]>([])
  const [manageAction, setManageAction]   = useState('')
  const [checking, setChecking]           = useState(false)
  const [managingError, setManagingError] = useState('')
  const [closeNote, setCloseNote]         = useState('')
  const [emotional, setEmotional]         = useState<boolean | null>(null)
  const [countdown, setCountdown]         = useState(0)

  useEffect(() => {
    document.body.setAttribute('data-window', 'overlay')
    return () => document.body.removeAttribute('data-window')
  }, [])

  useEffect(() => {
    window.api.getActiveTrade().then(active => {
      setTrade(active)
      setPriceAlerts(active?.priceAlertEvents ?? [])
    })
    window.api.getSettings().then(setSettings)
    const offCountdown = window.api.onCountdownTick(s => setCountdown(s))
    const offPriceAlert = window.api.onPriceAlert(event => {
      setPriceAlerts(alerts => alerts.some(alert => alert.target === event.target) ? alerts : [...alerts, event])
    })
    return () => { offCountdown(); offPriceAlert() }
  }, [])

  useEffect(() => {
    if (!trade) return
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - trade.lockedAt) / 1000)), 1000)
    return () => clearInterval(t)
  }, [trade])

  async function startManagement() {
    if (!manageAction || checking) return
    setManagingError('')
    setChecking(true)
    const result = await window.api.managementStart(manageAction).finally(() => setChecking(false))
    if (!result.success) { setManagingError(result.error ?? 'Could not start management.'); return }
    setStep('idle'); setManageAction('')
  }

  async function confirmClose() {
    if (!trade || emotional === null || closeNote.trim().length < 20) return
    setStep('countdown')
    // Releasing closes this window; the journal opens in its own
    await window.api.lockRelease(trade.id, 'manual_close', closeNote, emotional)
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

            {settings?.motivationalQuotes && <p className="ov-quote">"{quote}"</p>}

            {priceAlerts.map(alert => (
              <p key={alert.target} role="alert" className="ov-price-alert">
                Price target reached: {alert.price} (target {alert.target})
              </p>
            ))}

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
              MT5 unlocks for <strong>{settings?.managementCountdownSeconds ?? 30} seconds</strong> once it confirms you are in profit, which can take up to a minute. The overlay closes and a timer appears in the corner. It re-locks when time is up.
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
              <button className={`ov-btn ov-btn--primary${!manageAction || checking ? ' disabled' : ''}`}
                onClick={startManagement} disabled={!manageAction || checking}>
                {checking ? 'Checking profit…' : 'Unlock MT5'}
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

            <label className="ov-field-label">What kind of exit is this? *</label>
            <div className="ov-exit-row">
              <button className={`ov-exit-btn${emotional === false ? ' selected' : ''}`}
                aria-pressed={emotional === false} onClick={() => setEmotional(false)}>
                📋 Planned exit
              </button>
              <button className={`ov-exit-btn ov-exit-btn--emotional${emotional === true ? ' selected' : ''}`}
                aria-pressed={emotional === true} onClick={() => setEmotional(true)}>
                😰 Fear / emotion
              </button>
            </div>
            {emotional && (
              <p className="ov-hint-warn">This will be logged as a discipline break.</p>
            )}

            <label className="ov-field-label" style={{ marginTop: 14 }}>Why are you closing? *</label>
            <textarea className="ov-textarea"
              placeholder="e.g. Setup invalidated — price broke key structure level. Not fear-based."
              value={closeNote} onChange={e => setCloseNote(e.target.value)} />

            {closeNote.trim().length > 0 && closeNote.trim().length < 20 && (
              <p className="ov-hint-warn">Be more specific — at least 20 characters.</p>
            )}

            <div className="ov-modal-actions">
              <button className="ov-btn ov-btn--ghost" onClick={() => { setStep('idle'); setCloseNote(''); setEmotional(null) }}>
                Cancel
              </button>
              <button className={`ov-btn ov-btn--danger${emotional === null || closeNote.trim().length < 20 ? ' disabled' : ''}`}
                onClick={confirmClose} disabled={emotional === null || closeNote.trim().length < 20}>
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

    </div>
  )
}
