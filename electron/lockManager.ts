import { BrowserWindow } from 'electron'
import { suspendMt5, resumeMt5 } from './processManager'
import { createOverlayWindow, destroyOverlayWindow, getMainWindow } from './main'
import { updateTrade } from './db'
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

  // Suspend MT5 — keeps the trade live but freezes the UI
  const suspend = await suspendMt5()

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

  // Resume MT5 so the trader can interact with it again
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
      win.webContents.send('lock:countdown-tick', remaining)
      if (remaining <= 0) {
        clearInterval(interval)
        resolve(true)
      }
    }, 1000)
  })
}
