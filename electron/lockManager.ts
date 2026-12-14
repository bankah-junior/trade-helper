import { BrowserWindow } from 'electron'
import { suspendMt5, resumeMt5 } from './processManager'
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

  const suspend = await suspendMt5()

  // Kill any configured blocked apps (distraction apps)
  const { blockedApps } = getSettings()
  if (blockedApps.length > 0) {
    const { exec } = await import('child_process')
    const { promisify } = await import('util')
    const execA = promisify(exec)
    for (const name of blockedApps) {
      try {
        if (process.platform === 'win32') await execA(`taskkill /F /IM "${name}"`)
        else await execA(`pkill -x "${name.replace(/\.exe$/i, '')}"`)
      } catch { /* not running — that's fine */ }
    }
  }

  state.isLocked = true
  state.tradeId = tradeId
  state.lockedAt = Date.now()
  state.scheduledUnlockAt = scheduledUnlockAt

  // Cover only the display MT5 is on
  await createOverlayWindow()

  // Watch if MT5 moves to another screen (startMt5DisplayWatch is called inside createOverlayWindow)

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

  return { success: true, message: suspend.message }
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

  await resumeMt5()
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

export async function runUnlockCountdown(
  seconds: number,
  win: BrowserWindow
): Promise<boolean> {
  return new Promise((resolve) => {
    let remaining = seconds
    const interval = setInterval(() => {
      remaining--
      // Broadcast to all overlay windows so the countdown shows everywhere
      broadcastToOverlays('lock:countdown-tick', remaining)
      if (remaining <= 0) {
        clearInterval(interval)
        resolve(true)
      }
    }, 1000)
  })
}
