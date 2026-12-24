import { clearMt5LockTarget, getMt5DisplayBounds, killMt5, launchMt5, startMt5Blocker, stopMt5Blocker } from './processManager'
import {
  createOverlayWindow, destroyOverlayWindow,
  createWidgetWindow, destroyWidgetWindow,
  destroyTimerWindow, createJournalWindow,
  getMainWindow, broadcastToOverlays,
} from './main'
import { getActiveTrade, updateTrade, getSettings } from './db'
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

// setTimeout fires immediately for longer delays than this
const MAX_TIMEOUT_MS = 2 ** 31 - 1

// True while activateLock is still closing MT5
let activating = false
// True while releaseLock is restoring MT5
let releasing = false

export function getLockState() { return { ...state } }

/** False as soon as a release begins, so in-flight work knows not to re-lock MT5. */
export function isLockActive(tradeId: string): boolean {
  return state.isLocked && !releasing && state.tradeId === tradeId
}

function scheduleUnlock(tradeId: string, unlockAt: number) {
  const delay = Math.max(0, unlockAt - Date.now())
  state.autoUnlockTimer = setTimeout(() => {
    if (Date.now() < unlockAt) scheduleUnlock(tradeId, unlockAt)
    else void releaseLock(tradeId, 'auto_timer', 'Auto-unlock at scheduled time.', false)
  }, Math.min(delay, MAX_TIMEOUT_MS))
}

export async function activateLock(
  tradeId: string,
  scheduledUnlockAt: number | null,
  mt5InstancePath?: string | null
): Promise<{ success: boolean; message: string }> {
  if (state.isLocked || activating) return { success: false, message: 'Already locked.' }
  if (scheduledUnlockAt && scheduledUnlockAt <= Date.now()) {
    return { success: false, message: 'The auto-unlock time has already passed. Choose a later time or leave it blank.' }
  }

  activating = true
  try {
    const { blockedApps, lockStyle, showWidget } = getSettings()

    // MT5's window is gone once it is killed, so find its display first
    const mt5Bounds = lockStyle === 'fullscreen'
      ? await getMt5DisplayBounds(mt5InstancePath).catch(() => null)
      : null

    // Layer 1: Kill MT5
    const kill = await killMt5(mt5InstancePath)
    if (!kill.success) return kill

    // Kill distraction apps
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

    // Layer 2: Relaunch blocker
    startMt5Blocker()

    // Show lock UI based on setting
    if (lockStyle === 'fullscreen') {
      createOverlayWindow(mt5Bounds)
      const main = getMainWindow()
      if (main) main.hide()
    } else {
      // Widget mode — main window stays visible, widget floats on top
      createWidgetWindow(showWidget)
    }

    if (scheduledUnlockAt) scheduleUnlock(tradeId, scheduledUnlockAt)

    return { success: true, message: kill.message }
  } finally {
    activating = false
  }
}

/** Locks again at startup if the app closed, crashed, or the PC restarted during a lock. */
export async function resumeLock(): Promise<void> {
  const trade = getActiveTrade()
  if (!trade) return

  if (trade.unlockScheduledAt && trade.unlockScheduledAt <= Date.now()) {
    updateTrade(trade.id, {
      status: 'completed',
      unlockedAt: trade.unlockScheduledAt,
      unlockReason: 'auto_timer',
      unlockNote: 'Auto-unlock time passed while the app was closed.',
      brokeDisc: false,
    })
    createJournalWindow(trade.id, 'auto_timer', null)
    return
  }

  const result = await activateLock(trade.id, trade.unlockScheduledAt, trade.mt5InstancePath)
  if (!result.success) console.error('Could not resume the lock:', result.message)
}

export async function releaseLock(
  tradeId: string,
  reason: UnlockReason,
  note: string,
  brokeDisc: boolean,
  profit: number | null = null
): Promise<{ success: boolean }> {
  if (!isLockActive(tradeId)) return { success: false }

  releasing = true
  try {
    if (state.autoUnlockTimer) {
      clearTimeout(state.autoUnlockTimer)
      state.autoUnlockTimer = null
    }

    stopMt5Blocker()
    destroyOverlayWindow()
    destroyWidgetWindow()
    destroyTimerWindow()

    updateTrade(tradeId, {
      status: 'completed',
      unlockedAt: Date.now(),
      unlockReason: reason,
      unlockNote: note,
      brokeDisc,
    })

    const launch = await launchMt5()
    if (!launch.success) console.error(launch.message)
  } catch (error) {
    console.error('Could not finish releasing the lock cleanly:', error)
  } finally {
    clearMt5LockTarget()
    state.isLocked = false
    state.tradeId = null
    state.lockedAt = null
    state.scheduledUnlockAt = null
    releasing = false
  }

  const main = getMainWindow()
  if (main) { main.show(); main.focus(); main.webContents.send('lock:released') }

  // The lock windows are gone, so journaling happens in a window of its own
  createJournalWindow(tradeId, reason, profit)

  return { success: true }
}

export async function runUnlockCountdown(seconds: number): Promise<void> {
  // Countdown runs in main process — no dependency on any window
  // Ticks are broadcast to whatever UI is showing (overlay or widget)
  return new Promise((resolve) => {
    let remaining = seconds
    const interval = setInterval(() => {
      remaining--
      broadcastToOverlays('lock:countdown-tick', remaining)
      if (remaining <= 0) { clearInterval(interval); resolve() }
    }, 1000)
  })
}
