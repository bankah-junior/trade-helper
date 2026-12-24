import React, { useEffect, useState } from 'react'
import type { JournalEntry, Trade } from '../../electron/types'
import { useWindowTheme } from '../hooks/useTheme'

const HEADINGS: Record<string, { title: string; text: string }> = {
  tp_hit:       { title: '🎯 Take profit hit!',  text: "You let the trade run to its target. That's discipline." },
  sl_hit:       { title: '🛑 Stop loss hit',     text: 'Your risk was managed. The stop did its job.' },
  auto_timer:   { title: '⏰ Scheduled unlock',  text: 'MT5 is unlocked. Journal the trade if it is finished.' },
  manual_close: { title: 'Trade unlocked',       text: '30 seconds. Future you will thank you.' },
}

const DEFAULT_HEADING = { title: 'Journal this trade', text: 'What happened, and what did you learn?' }

const OUTCOMES: JournalEntry['outcome'][] = ['win', 'loss', 'breakeven', 'unknown']

function readPrompt() {
  const params = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
  const rawProfit = params.get('profit')
  const profit = rawProfit === null ? null : Number(rawProfit)
  return {
    tradeId: params.get('tradeId') ?? '',
    reason: params.get('reason') ?? '',
    profit: profit !== null && Number.isFinite(profit) ? profit : null,
  }
}

function outcomeFor(profit: number | null): JournalEntry['outcome'] {
  if (profit === null) return 'unknown'
  return profit > 0 ? 'win' : profit < 0 ? 'loss' : 'breakeven'
}

export default function JournalPromptPage() {
  useWindowTheme()
  const [prompt] = useState(readPrompt)
  const [trade, setTrade] = useState<Trade | null>(null)
  const [outcome, setOutcome] = useState(outcomeFor(prompt.profit))
  const [pnl, setPnl] = useState(prompt.profit === null ? '' : prompt.profit.toFixed(2))
  const [reflection, setReflection] = useState('')
  const [emotional, setEmotional] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    window.api.getAllTrades().then(trades => setTrade(trades.find(t => t.id === prompt.tradeId) ?? null))
  }, [prompt.tradeId])

  // Closed by hand somewhere else, such as a phone, so the lock window never asked
  const askExitType = trade?.unlockReason === 'manual_close' && !!trade.unlockNote?.startsWith('Auto-detected')

  async function save() {
    setSaving(true)
    setError('')
    try {
      if (askExitType && emotional !== null) {
        await window.api.updateTrade(prompt.tradeId, { brokeDisc: emotional })
      }
      await window.api.saveJournal({
        id: `${prompt.tradeId}-journal`,
        tradeId: prompt.tradeId,
        outcome,
        pnl: pnl ? Number(pnl) : null,
        reflection,
        createdAt: Date.now(),
      })
      window.close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setSaving(false)
    }
  }

  const heading = HEADINGS[prompt.reason] ?? DEFAULT_HEADING

  return (
    <main style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <h1 style={{ fontSize: 20 }}>{heading.title}</h1>
        <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>{heading.text}</p>
        {trade && <strong>{trade.symbol} {trade.direction}</strong>}
      </div>

      {askExitType && (
        <div className="form-group">
          <label>You closed this during the lock. Why?</label>
          <div style={{ display: 'flex', gap: 6 }}>
            {([[false, '📋 Planned exit'], [true, '😰 Fear / emotion']] as const).map(([value, text]) => (
              <button key={text} aria-pressed={emotional === value} onClick={() => setEmotional(value)}
                className={`btn ${emotional === value ? 'btn-primary' : 'btn-ghost'}`}
                style={{ flex: 1, padding: '8px 4px', fontSize: 12, justifyContent: 'center' }}>
                {text}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="form-group">
        <label>Outcome</label>
        <div style={{ display: 'flex', gap: 6 }}>
          {OUTCOMES.map(o => (
            <button key={o} aria-pressed={outcome === o} onClick={() => setOutcome(o)}
              className={`btn ${outcome === o ? 'btn-primary' : 'btn-ghost'}`}
              style={{ flex: 1, padding: '8px 4px', fontSize: 11, justifyContent: 'center' }}>
              {o.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <div className="form-group">
        <label htmlFor="journal-pnl">P&amp;L (optional)</label>
        <input id="journal-pnl" type="number" step="any" placeholder="e.g. 45.20"
          value={pnl} onChange={e => setPnl(e.target.value)} />
      </div>

      <div className="form-group">
        <label htmlFor="journal-reflection">Reflection</label>
        <textarea id="journal-reflection" placeholder="What did you learn? Did you follow your plan?"
          value={reflection} onChange={e => setReflection(e.target.value)} />
      </div>

      {error && <p role="alert" style={{ color: 'var(--danger)', fontSize: 13 }}>Could not save: {error}</p>}

      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn btn-ghost" onClick={() => window.close()}>Skip</button>
        <button className="btn btn-primary" onClick={save} disabled={saving} style={{ flex: 1, justifyContent: 'center' }}>
          Save &amp; close
        </button>
      </div>
    </main>
  )
}
