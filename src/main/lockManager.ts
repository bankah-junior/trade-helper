import { BrowserWindow } from 'electron'
import { killMt5 } from './processManager'
import { createOverlayWindow, destroyOverlayWindow, getMainWindow } from './main'
import { updateTrade } from './db'
import type { UnlockReason } from '../shared/types'

interface LockState {
  isLocked: boolean
  tradeId: string | null
  lockedAt: number | null
  scheduledUnlockAt: number | null
  unlockCountdownActive: boolean
  autoUnlockTimer: ReturnType<typeof setTimeout> | null
}

const state: LockState = {
  isLocked: false,
  tradeId: null,
  lockedAt: null,
  scheduledUnlockAt: null,
  unlockCountdownActive: false,
  autoUnlockTimer: null,
}

export function getLockState() {
  return { ...state }
}

/**
 * Activates lock mode:
 * 1. Kills MT5
 * 2. Opens fullscreen overlay
 * 3. Hides main window
 * 4. Schedules auto-unlock if requested
 */
export async function activateLock(
  tradeId: string,
  scheduledUnlockAt: number | null
): Promise<{ success: boolean; message: string }> {
  if (state.isLocked) {
    return { success: false, message: 'Already locked.' }
  }

  const kill = await killMt5()
  // Not a fatal error if MT5 wasn't open

  state.isLocked = true
  state.tradeId = tradeId
  state.lockedAt = Date.now()
  state.scheduledUnlockAt = scheduledUnlockAt

  createOverlayWindow()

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

/**
 * Releases lock mode:
 * 1. Destroys overlay
 * 2. Shows main window
 * 3. Optionally re-launches MT5
 */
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

  destroyOverlayWindow()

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

/**
 * Runs the unlock countdown — ticks every second.
 * Returns true when the countdown completes without being cancelled.
 */
export async function runUnlockCountdown(
  seconds: number,
  win: BrowserWindow
): Promise<boolean> {
  return new Promise((resolve) => {
    let remaining = seconds
    const interval = setInterval(() => {
      remaining--
      win.webContents.send('lock:countdown-tick', remaining)
      if (remaining <= 0) {
        clearInterval(interval)
        resolve(true)
      }
    }, 1000)
  })
}
