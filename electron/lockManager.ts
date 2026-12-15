import { clearMt5LockTarget, killMt5, launchMt5, startMt5Blocker, stopMt5Blocker } from './processManager'
import {
  createOverlayWindow, destroyOverlayWindow,
  createWidgetWindow, destroyWidgetWindow,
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

export function getLockState() { return { ...state } }

export async function activateLock(
  tradeId: string,
  scheduledUnlockAt: number | null,
  mt5InstancePath?: string | null
): Promise<{ success: boolean; message: string }> {
  if (state.isLocked) return { success: false, message: 'Already locked.' }

  // Layer 1: Kill MT5
  const kill = await killMt5(mt5InstancePath)
  if (!kill.success) return kill

  // Kill distraction apps
  const { blockedApps, lockStyle, showWidget } = getSettings()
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

  // Show lock UI based on setting
  if (lockStyle === 'fullscreen') {
    await createOverlayWindow()
    const main = getMainWindow()
    if (main) main.hide()
  } else {
    // Widget mode — main window stays visible, widget floats on top
    createWidgetWindow(showWidget)
  }

  // Layer 2: Relaunch blocker
  startMt5Blocker()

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

  stopMt5Blocker()
  destroyOverlayWindow()
  destroyWidgetWindow()

  const launch = await launchMt5()
  if (!launch.success) console.error(launch.message)
  clearMt5LockTarget()

  const main = getMainWindow()
  if (main) { main.show(); main.focus(); main.webContents.send('lock:released') }

  state.isLocked = false
  state.tradeId = null
  state.lockedAt = null
  state.scheduledUnlockAt = null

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
