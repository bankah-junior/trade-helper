import React, { useState, useEffect } from 'react'
import './TimerPage.css'

const ACTION_LABELS: Record<string, string> = {
  breakeven:     'Move to Breakeven',
  trail_stop:    'Adjust Trail Stop',
  partial_close: 'Partial Close',
}

export default function TimerPage() {
  const [seconds, setSeconds] = useState<number | null>(null)
  const [duration, setDuration] = useState<number | null>(null)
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

    window.api.getSettings().then(settings => setDuration(settings.managementCountdownSeconds))
    const off = window.api.onManagementTick(s => setSeconds(s))
    return off
  }, [])

  const urgent = seconds !== null && seconds <= 10
  const progress = seconds !== null && duration
    ? Math.max(0, Math.min(1, seconds / duration))
    : 1
  const circumference = 2 * Math.PI * 42

  return (
    <div className={`timer-widget${urgent ? ' timer-widget--urgent' : ''}`}>
      <div className="timer-header">
        <span className="timer-symbol">{symbol}</span>
        <span className="timer-action">{ACTION_LABELS[action] ?? action}</span>
      </div>

      <div className="timer-ring" aria-label={`${seconds ?? '—'} seconds remaining`}>
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle className="timer-ring-track" cx="50" cy="50" r="42" />
          <circle
            className="timer-ring-progress"
            cx="50" cy="50" r="42"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - progress)}
          />
        </svg>
        <div className="timer-countdown">
          <span>{seconds !== null ? String(seconds).padStart(2, '0') : '—'}</span>
          <span className="timer-s">sec</span>
        </div>
      </div>

      <div className="timer-warning">
        {urgent ? 'Locking soon!' : 'Locking when timer ends'}
      </div>
    </div>
  )
}
