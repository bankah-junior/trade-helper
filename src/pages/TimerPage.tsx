import React, { useState, useEffect } from 'react'
import './TimerPage.css'

const ACTION_LABELS: Record<string, string> = {
  breakeven:     'Move to Breakeven',
  trail_stop:    'Adjust Trail Stop',
  partial_close: 'Partial Close',
}

export default function TimerPage() {
  const [seconds, setSeconds] = useState<number | null>(null)
  const [symbol, setSymbol]   = useState('')
  const [action, setAction]   = useState('')

  useEffect(() => {
    document.body.setAttribute('data-window', 'timer')
    return () => document.body.removeAttribute('data-window')
  }, [])

  useEffect(() => {
    // Parse query params from the hash URL: #/timer?symbol=XAUUSD&action=breakeven
    const hash = window.location.hash       // e.g. "#/timer?symbol=XAUUSD&action=breakeven"
    const qIdx = hash.indexOf('?')
    if (qIdx !== -1) {
      const params = new URLSearchParams(hash.slice(qIdx + 1))
      setSymbol(params.get('symbol') ?? '')
      setAction(params.get('action') ?? '')
    }

    const off = window.api.onManagementTick(s => setSeconds(s))
    return off
  }, [])

  const urgent = seconds !== null && seconds <= 10

  return (
    <div className="timer-widget" style={{ borderColor: urgent ? '#ef4444' : '#f59e0b' }}>
      <div className="timer-header">
        <span className="timer-pulse" style={{ background: urgent ? '#ef4444' : '#f59e0b' }} />
        <span className="timer-symbol">{symbol}</span>
      </div>

      <div className="timer-countdown" style={{ color: urgent ? '#ef4444' : '#f59e0b' }}>
        {seconds !== null ? String(seconds).padStart(2, '0') : '—'}
        <span className="timer-s">s</span>
      </div>

      <div className="timer-action">{ACTION_LABELS[action] ?? action}</div>
      <div className="timer-warning" style={{ color: urgent ? '#ef4444' : '#94a3b8' }}>
        {urgent ? 'Locking soon!' : 'Locking when timer ends'}
      </div>
    </div>
  )
}
