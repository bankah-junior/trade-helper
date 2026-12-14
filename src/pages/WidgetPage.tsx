import React, { useState, useEffect } from 'react'
import { Lock, Settings2, X, ChevronDown, ChevronUp } from 'lucide-react'
import type { Trade, PriceAlertEvent } from '../../electron/types'
import { formatDuration, riskReward } from '../utils'
import { useWindowTheme } from '../hooks/useTheme'
import { getPriceAlertTarget, getPriceAlertTargets, isPriceAlertMode } from '../../electron/priceAlert'
import './WidgetPage.css'

type WidgetStep = 'idle' | 'manage' | 'close' | 'countdown' | 'journal' | 'auto-closed'

export default function WidgetPage() {
  useWindowTheme()
  const [trade, setTrade]     = useState<Trade | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [step, setStep]       = useState<WidgetStep>('idle')
  const [expanded, setExpanded] = useState(false)
  const [livePrice, setLivePrice] = useState<number | null>(null)
  const [liveSymbol, setLiveSymbol] = useState('')
  const [priceFeedError, setPriceFeedError] = useState('')
  const [priceAlerts, setPriceAlerts] = useState<PriceAlertEvent[]>([])

  // Close flow
  const [closeNote, setCloseNote]   = useState('')
  const [countdown, setCountdown]   = useState(0)

  // Manage flow
  const [manageAction, setManageAction]   = useState('')
  const [managingError, setManagingError] = useState('')

  // Journal
  const [outcome, setOutcome]       = useState<'win'|'loss'|'breakeven'|'unknown'>('unknown')
  const [pnl, setPnl]               = useState('')
  const [reflection, setReflection] = useState('')

  // Auto-close
  const [autoReason, setAutoReason] = useState('')
  const [autoProfit, setAutoProfit] = useState<number | null>(null)

  useEffect(() => {
    document.body.setAttribute('data-window', 'widget')
    return () => document.body.removeAttribute('data-window')
  }, [])

  useEffect(() => {
    window.api.getActiveTrade().then(activeTrade => {
      setTrade(activeTrade)
      if (activeTrade?.priceAlertEvents?.length) {
        setPriceAlerts(activeTrade.priceAlertEvents)
      } else if (activeTrade?.priceAlertTriggered && activeTrade.priceAlertTriggeredPrice != null &&
          isPriceAlertMode(activeTrade.priceAlertMode)) {
        const target = getPriceAlertTarget(activeTrade)
        if (target !== null) {
          setPriceAlerts([{
            price: activeTrade.priceAlertTriggeredPrice,
            target,
            mode: activeTrade.priceAlertMode,
          }])
        }
      }
    })
    const offCountdown = window.api.onCountdownTick(s => setCountdown(s))
    const offAutoClose = window.api.onAutoClose(({ reason, profit }) => {
      setAutoReason(reason); setAutoProfit(profit); setStep('auto-closed')
    })
    const offPriceUpdate = window.api.onPriceUpdate(({ price, symbol }) => {
      setLivePrice(price)
      setLiveSymbol(symbol)
      setPriceFeedError('')
    })
    const offPriceFeedError = window.api.onPriceFeedError(setPriceFeedError)
    const offPriceAlert = window.api.onPriceAlert(event => {
      setPriceAlerts(alerts => alerts.some(alert => alert.target === event.target)
        ? alerts
        : [...alerts, event])
    })
    return () => {
      offCountdown()
      offAutoClose()
      offPriceUpdate()
      offPriceFeedError()
      offPriceAlert()
    }
  }, [])

  useEffect(() => {
    if (!trade) return
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - trade.lockedAt) / 1000)), 1000)
    return () => clearInterval(t)
  }, [trade])

  useEffect(() => {
    const root = document.querySelector<HTMLElement>('.wg-root')
    if (!root) return

    const resizeToContent = () => window.api.widgetResize(Math.ceil(root.getBoundingClientRect().height))
    const observer = new ResizeObserver(resizeToContent)
    observer.observe(root)
    resizeToContent()
    return () => observer.disconnect()
  }, [trade, step, expanded])

  async function startManagement() {
    if (!manageAction) return
    setManagingError('')
    const result = await window.api.managementStart(manageAction)
    if (!result.success) { setManagingError(result.error ?? 'Could not start.'); return }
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
    <div className="wg-root wg-connecting">
      <Lock size={14} color="#3b82f6" />
      <span>Connecting...</span>
    </div>
  )

  const rr = riskReward(trade.entryPrice, trade.stopLoss, trade.takeProfit)
  const alertTargets = getPriceAlertTargets(trade)
  const rootClassName = `wg-root${priceAlerts.length ? ' wg-price-alert' : ''}`

  // ── Expanded journal / modal states ────────────────────────────────────────
  if (step === 'close') return (
    <div className={`${rootClassName} wg-modal`}>
      <div className="wg-modal-title">Why are you closing?</div>
      <textarea className="wg-textarea"
        placeholder="Min 20 characters — no reason, no exit."
        value={closeNote} onChange={e => setCloseNote(e.target.value)} />
      {closeNote.length > 0 && closeNote.length < 20 &&
        <span className="wg-hint">Be more specific ({closeNote.length}/20)</span>}
      <div className="wg-row" style={{ marginTop: 8 }}>
        <button className="wg-btn wg-btn-ghost" onClick={() => { setStep('idle'); setCloseNote('') }}>Cancel</button>
        <button className={`wg-btn wg-btn-danger${closeNote.trim().length < 20 ? ' disabled' : ''}`}
          onClick={confirmClose} disabled={closeNote.trim().length < 20}>Confirm Close</button>
      </div>
    </div>
  )

  if (step === 'manage') return (
    <div className={`${rootClassName} wg-modal`}>
      <div className="wg-modal-title">Manage Position</div>
      {managingError && <div className="wg-error">{managingError}</div>}
      {[
        { value: 'breakeven',     label: '⚖️ Breakeven' },
        { value: 'trail_stop',    label: '📐 Trail Stop' },
        { value: 'partial_close', label: '✂️ Partial Close' },
      ].map(o => (
        <button key={o.value}
          className={`wg-action-opt${manageAction === o.value ? ' selected' : ''}`}
          onClick={() => { setManageAction(o.value); setManagingError('') }}>
          {o.label}
        </button>
      ))}
      <div className="wg-row" style={{ marginTop: 8 }}>
        <button className="wg-btn wg-btn-ghost" onClick={() => { setStep('idle'); setManageAction('') }}>Cancel</button>
        <button className={`wg-btn wg-btn-primary${!manageAction ? ' disabled' : ''}`}
          onClick={startManagement} disabled={!manageAction}>Unlock MT5</button>
      </div>
    </div>
  )

  if (step === 'countdown') return (
    <div className={`${rootClassName} wg-modal`} style={{ textAlign: 'center' }}>
      <div className="wg-countdown">{countdown}</div>
      <div className="wg-modal-title">Cooling off...</div>
    </div>
  )

  if (step === 'auto-closed') return (
    <div className={`${rootClassName} wg-modal`} style={{ textAlign: 'center' }}>
      <div style={{ fontSize: 28 }}>{autoReason === 'tp_hit' ? '🎯' : '🛑'}</div>
      <div className="wg-modal-title" style={{ color: autoReason === 'tp_hit' ? '#22c55e' : '#ef4444' }}>
        {autoReason === 'tp_hit' ? 'Take Profit Hit!' : 'Stop Loss Hit'}
      </div>
      {autoProfit !== null && (
        <div style={{ fontWeight: 800, fontSize: 20, color: autoProfit >= 0 ? '#22c55e' : '#ef4444', margin: '6px 0' }}>
          {autoProfit >= 0 ? '+' : ''}{autoProfit.toFixed(2)}
        </div>
      )}
      <button className="wg-btn wg-btn-primary" style={{ width: '100%', marginTop: 8 }}
        onClick={() => setStep('journal')}>Journal</button>
    </div>
  )

  if (step === 'journal') return (
    <div className={`${rootClassName} wg-modal`}>
      <div className="wg-modal-title">Quick Journal</div>
      <div className="wg-row" style={{ marginBottom: 8 }}>
        {(['win','loss','breakeven','unknown'] as const).map(o => (
          <button key={o} onClick={() => setOutcome(o)}
            className={`wg-outcome${outcome === o ? ' selected-' + o : ''}`}>
            {o === 'win' ? '✓' : o === 'loss' ? '✗' : o === 'breakeven' ? '=' : '?'}
          </button>
        ))}
      </div>
      <input type="number" className="wg-input" placeholder="P&L (optional)"
        value={pnl} onChange={e => setPnl(e.target.value)} />
      <textarea className="wg-textarea" placeholder="Reflection..."
        value={reflection} onChange={e => setReflection(e.target.value)} style={{ marginTop: 6 }} />
      <button className="wg-btn wg-btn-primary" style={{ width: '100%', marginTop: 8 }} onClick={submitJournal}>
        Save & Close
      </button>
    </div>
  )

  // ── Idle — the main widget face ─────────────────────────────────────────────
  return (
    <div className={rootClassName}>
      {/* Header row */}
      <div className="wg-header">
        <div className="wg-header-left">
          <span className="wg-pulse" />
          <span className="wg-symbol">{trade.symbol}</span>
          <span className={`wg-dir wg-dir--${trade.direction.toLowerCase()}`}>{trade.direction}</span>
        </div>
        <div className="wg-header-right">
          <span className="wg-elapsed">{formatDuration(elapsed)}</span>
          <button
            className="wg-icon-btn"
            onClick={() => setExpanded(e => !e)}
            title={expanded ? 'Hide details' : 'Show details'}
            aria-label={expanded ? 'Hide trade details' : 'Show trade details'}
            aria-expanded={expanded}>
            {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
        </div>
      </div>

      {priceAlerts.map(alert => (
        <div key={alert.target} className="wg-alert-banner" role="alert">
          <strong>Price target reached</strong>
          <span>{alert.price} (target {alert.target})</span>
        </div>
      ))}
      {priceFeedError && (
        <div className="wg-feed-warning" role="status">{priceFeedError}</div>
      )}

      {/* Expanded details */}
      {expanded && (
        <div className="wg-details">
          <div className="wg-detail-row">
            <span>Entry</span><strong>{trade.entryPrice}</strong>
          </div>
          {livePrice !== null && (
            <div className="wg-detail-row">
              <span>Live {liveSymbol}</span><strong>{livePrice}</strong>
            </div>
          )}
          {alertTargets.map(({ value, target }) => (
            <div key={value} className="wg-detail-row">
              <span>Alert target</span><strong>{target}</strong>
            </div>
          ))}
          <div className="wg-detail-row">
            <span>SL</span><strong style={{ color: '#ef4444' }}>{trade.stopLoss > 0 ? trade.stopLoss : '—'}</strong>
          </div>
          <div className="wg-detail-row">
            <span>TP</span><strong style={{ color: '#22c55e' }}>{trade.takeProfit > 0 ? trade.takeProfit : '—'}</strong>
          </div>
          <div className="wg-detail-row">
            <span>R:R</span><strong style={{ color: '#f59e0b' }}>1:{rr}</strong>
          </div>
        </div>
      )}

      {/* Action buttons */}
      <div className="wg-actions">
        <button className="wg-btn wg-btn-manage" onClick={() => setStep('manage')}>
          <Settings2 size={11} /> Manage
        </button>
        <button className="wg-btn wg-btn-close-trade" onClick={() => setStep('close')}>
          <X size={11} /> Close
        </button>
      </div>
    </div>
  )
}
