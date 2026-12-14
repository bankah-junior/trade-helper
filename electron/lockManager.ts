import { BrowserWindow } from 'electron'
import { killMt5, launchMt5, startMt5Blocker, stopMt5Blocker } from './processManager'
import {
  createOverlayWindow, destroyOverlayWindow,
  getMainWindow, broadcastToOverlays,
} from './main'
import { updateTrade, getSettings } from './db'
import type { UnlockReason } from './types'

interface LockState {
  isLocked: boolean
  tradeId: string | null
  lockedAt: number | null
  scheduledUnlockAt: number | null
  autoUnlockTimer: ReturnType<typeof setTimeout> | null
}

const state: LockState = {
  isLocked: false,
  tradeId: null,
  lockedAt: null,
  scheduledUnlockAt: null,
  autoUnlockTimer: null,
}

export function getLockState() {
  return { ...state }
}

export async function activateLock(
  tradeId: string,
  scheduledUnlockAt: number | null
): Promise<{ success: boolean; message: string }> {
  if (state.isLocked) {
    return { success: false, message: 'Already locked.' }
  }

  // ── Layer 1: Kill MT5 ─────────────────────────────────────────────────────
  // Trade stays live — SL/TP are server-side on the broker.
  const kill = await killMt5()

  // Kill any configured distraction apps
  const { blockedApps } = getSettings()
  if (blockedApps.length > 0) {
    const { exec } = await import('child_process')
    for (const name of blockedApps) {
      try {
        if (process.platform === 'win32') exec(`taskkill /F /IM "${name}" >nul 2>&1`)
        else exec(`pkill -9 -x "${name.replace(/\.exe$/i, '')}" 2>/dev/null`)
      } catch { /* not running */ }
    }
  }

  state.isLocked = true
  state.tradeId = tradeId
  state.lockedAt = Date.now()
  state.scheduledUnlockAt = scheduledUnlockAt

  // Cover only the display MT5 was on
  await createOverlayWindow()

  // ── Layer 2: Start relaunch blocker ──────────────────────────────────────
  // Kills MT5 the instant it reappears — from any source.
  startMt5Blocker()

  const main = getMainWindow()
  if (main) main.hide()

  if (scheduledUnlockAt) {
    const delay = scheduledUnlockAt - Date.now()
    if (delay > 0) {
      state.autoUnlockTimer = setTimeout(() => {
        releaseLock(tradeId, 'auto_timer', 'Auto-unlock at scheduled time.', false)
      }, delay)
    }
  }

  return { success: true, message: kill.message }
}

export async function releaseLock(
  tradeId: string,
  reason: UnlockReason,
  note: string,
  brokeDisc: boolean
): Promise<{ success: boolean }> {
  if (!state.isLocked) return { success: false }

  if (state.autoUnlockTimer) {
    clearTimeout(state.autoUnlockTimer)
    state.autoUnlockTimer = null
  }

  updateTrade(tradeId, {
    status: 'completed',
    unlockedAt: Date.now(),
    unlockReason: reason,
    unlockNote: note,
    brokeDisc,
  })

  // Stop blocker FIRST so the relaunch isn't killed
  stopMt5Blocker()

  destroyOverlayWindow()

  // Relaunch MT5 so the trader can check their position
  await launchMt5()

  const main = getMainWindow()
  if (main) {
    main.show()
    main.focus()
    main.webContents.send('lock:released')
  }

  state.isLocked = false
  state.tradeId = null
  state.lockedAt = null
  state.scheduledUnlockAt = null

  return { success: true }
}

export async function runUnlockCountdown(
  seconds: number,
  win: BrowserWindow
): Promise<boolean> {
  return new Promise((resolve) => {
    let remaining = seconds
    const interval = setInterval(() => {
      remaining--
      broadcastToOverlays('lock:countdown-tick', remaining)
      if (remaining <= 0) {
        clearInterval(interval)
        resolve(true)
      }
    }, 1000)
  })
}
