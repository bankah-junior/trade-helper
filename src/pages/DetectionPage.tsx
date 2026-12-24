import React, { useEffect, useState } from 'react'
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Lock, X } from 'lucide-react'
import type { AssetClass, Mt5Position, Trade } from '../../electron/types'
import { generateId } from '../utils'
import { useWindowTheme } from '../hooks/useTheme'
import './DetectionPage.css'

const ASSET_CLASSES: AssetClass[] = ['commodity', 'forex', 'crypto', 'index', 'stock']

function readQuery(name: string): string | null {
  return new URLSearchParams(window.location.hash.split('?')[1] ?? '').get(name)
}

function readDetectedPosition(): { position: Mt5Position | null; error: string } {
  const serialized = readQuery('position')
  if (!serialized) return { position: null, error: 'The detected trade details are missing.' }

  try {
    const value: unknown = JSON.parse(serialized)
    if (!value || typeof value !== 'object') throw new Error('Invalid trade details.')
    const position = value as Partial<Mt5Position>
    if (typeof position.symbol !== 'string' ||
        (position.direction !== 'BUY' && position.direction !== 'SELL') ||
        typeof position.entryPrice !== 'number' ||
        typeof position.stopLoss !== 'number' ||
        typeof position.takeProfit !== 'number' ||
        typeof position.lotSize !== 'number' ||
        typeof position.ticket !== 'number' ||
        typeof position.profit !== 'number' ||
        !ASSET_CLASSES.includes(position.assetClass as AssetClass)) {
      throw new Error('The detected trade details are incomplete.')
    }
    return { position: position as Mt5Position, error: '' }
  } catch (error) {
    return {
      position: null,
      error: error instanceof Error ? error.message : 'Could not read the detected trade details.',
    }
  }
}

export default function DetectionPage() {
  useWindowTheme()
  const [detected, setDetected] = useState(readDetectedPosition)
  const [updated, setUpdated] = useState(() => readQuery('updated') === '1')
  const [locking, setLocking] = useState(false)
  const [error, setError] = useState(detected.error)

  useEffect(() => {
    document.body.setAttribute('data-window', 'detection')
    return () => document.body.removeAttribute('data-window')
  }, [])

  // SL or TP changed in MT5 while this popup was open
  useEffect(() => window.api.onNewPosition(position => {
    setDetected({ position, error: '' })
    setUpdated(true)
    setError('')
  }), [])

  async function lockTrade() {
    const position = detected.position
    if (!position) return
    if (position.stopLoss <= 0) {
      setError('Set a Stop Loss in MT5 before locking this trade.')
      return
    }

    setError('')
    setLocking(true)
    const now = Date.now()
    const trade: Trade = {
      id: generateId(),
      ticket: position.ticket,
      symbol: position.symbol,
      assetClass: position.assetClass,
      direction: position.direction,
      entryPrice: position.entryPrice,
      stopLoss: position.stopLoss,
      takeProfit: position.takeProfit,
      lotSize: position.lotSize,
      notes: '',
      mt5InstancePath: position.mt5InstancePath ?? null,
      priceAlertMode: 'none',
      priceAlertValues: [],
      pointSize: position.pointSize ?? null,
      priceAlertTriggered: false,
      priceAlertTriggeredPrice: null,
      priceAlertEvents: [],
      status: 'active',
      createdAt: now,
      lockedAt: now,
      unlockScheduledAt: null,
      unlockedAt: null,
      unlockReason: null,
      unlockNote: null,
      brokeDisc: false,
    }

    try {
      await window.api.saveTrade(trade)
      const result = await window.api.lockStart(trade.id, null)
      if (!result.success) {
        await window.api.updateTrade(trade.id, { status: 'cancelled' })
        setError(result.message)
        return
      }
      await window.api.detectionClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLocking(false)
    }
  }

  const position = detected.position
  const DirectionIcon = position?.direction === 'BUY' ? ArrowUpRight : ArrowDownRight

  return (
    <main className="detection-widget">
      <header className="detection-header">
        <div className="detection-heading">
          <span className="detection-indicator" />
          <span>{updated ? 'Position updated' : 'New position detected'}</span>
        </div>
        <button className="detection-dismiss-icon" onClick={() => window.api.detectionClose()} aria-label="Dismiss">
          <X size={15} />
        </button>
      </header>

      {position && (
        <>
          <div className="detection-position">
            <div className="detection-symbol">{position.symbol}</div>
            <span className={`detection-direction detection-direction--${position.direction.toLowerCase()}`}>
              <DirectionIcon size={14} /> {position.direction}
            </span>
          </div>

          <div className="detection-prices">
            <div><span>Entry</span><strong>{position.entryPrice}</strong></div>
            <div><span>Stop loss</span><strong className="detection-sl">{position.stopLoss || '—'}</strong></div>
            <div><span>Take profit</span><strong className="detection-tp">{position.takeProfit || '—'}</strong></div>
          </div>
        </>
      )}

      {error && (
        <div className="detection-error" role="alert">
          <AlertTriangle size={14} /> <span>{error}</span>
        </div>
      )}

      <footer className="detection-actions">
        <button className="detection-dismiss" onClick={() => window.api.detectionClose()}>
          Dismiss
        </button>
        <button className="detection-lock" onClick={lockTrade} disabled={!position || locking}>
          <Lock size={14} /> {locking ? 'Locking…' : 'Lock trade'}
        </button>
      </footer>
    </main>
  )
}
