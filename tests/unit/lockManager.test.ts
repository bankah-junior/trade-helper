import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppSettings } from '../../electron/types'

const mocks = vi.hoisted(() => ({
  clearMt5LockTarget: vi.fn(),
  killMt5: vi.fn(),
  launchMt5: vi.fn(),
  startMt5Blocker: vi.fn(),
  stopMt5Blocker: vi.fn(),
  createOverlayWindow: vi.fn(),
  destroyOverlayWindow: vi.fn(),
  createWidgetWindow: vi.fn(),
  destroyWidgetWindow: vi.fn(),
  getMainWindow: vi.fn(),
  broadcastToOverlays: vi.fn(),
  updateTrade: vi.fn(),
  getSettings: vi.fn(),
  mainWindow: {
    hide: vi.fn(),
    show: vi.fn(),
    focus: vi.fn(),
    webContents: { send: vi.fn() },
  },
}))

vi.mock('../../electron/processManager', () => ({
  clearMt5LockTarget: mocks.clearMt5LockTarget,
  killMt5: mocks.killMt5,
  launchMt5: mocks.launchMt5,
  startMt5Blocker: mocks.startMt5Blocker,
  stopMt5Blocker: mocks.stopMt5Blocker,
}))

vi.mock('../../electron/main', () => ({
  createOverlayWindow: mocks.createOverlayWindow,
  destroyOverlayWindow: mocks.destroyOverlayWindow,
  createWidgetWindow: mocks.createWidgetWindow,
  destroyWidgetWindow: mocks.destroyWidgetWindow,
  getMainWindow: mocks.getMainWindow,
  broadcastToOverlays: mocks.broadcastToOverlays,
}))

vi.mock('../../electron/db', () => ({
  updateTrade: mocks.updateTrade,
  getSettings: mocks.getSettings,
}))

const defaultSettings = {
  blockedApps: [],
  lockStyle: 'widget',
  showWidget: true,
} as AppSettings

describe('trade lock lifecycle', () => {
  let lockManager: typeof import('../../electron/lockManager')

  beforeEach(async () => {
    vi.useRealTimers()
    vi.resetModules()
    vi.clearAllMocks()
    mocks.killMt5.mockResolvedValue({ success: true, message: 'Stopped target terminal' })
    mocks.launchMt5.mockResolvedValue({ success: true, message: 'Restored target terminal' })
    mocks.getSettings.mockReturnValue(defaultSettings)
    mocks.getMainWindow.mockReturnValue(mocks.mainWindow)
    lockManager = await import('../../electron/lockManager')
  })

  it('does not activate UI or a blocker when terminal suspension fails', async () => {
    mocks.killMt5.mockResolvedValue({ success: false, message: 'Terminal identity is missing' })

    await expect(lockManager.activateLock('trade-1', null, null)).resolves.toEqual({
      success: false,
      message: 'Terminal identity is missing',
    })

    expect(lockManager.getLockState().isLocked).toBe(false)
    expect(mocks.startMt5Blocker).not.toHaveBeenCalled()
    expect(mocks.createWidgetWindow).not.toHaveBeenCalled()
  })

  it('uses the originating terminal, creates the widget, and starts the blocker on success', async () => {
    const result = await lockManager.activateLock('trade-1', null, 'C:\\Broker A\\terminal64.exe')

    expect(result.success).toBe(true)
    expect(mocks.killMt5).toHaveBeenCalledWith('C:\\Broker A\\terminal64.exe')
    expect(mocks.createWidgetWindow).toHaveBeenCalledWith(true)
    expect(mocks.startMt5Blocker).toHaveBeenCalledOnce()
    expect(lockManager.getLockState()).toMatchObject({
      isLocked: true,
      tradeId: 'trade-1',
      scheduledUnlockAt: null,
    })
  })

  it('uses the fullscreen overlay and hides the main window when configured', async () => {
    mocks.getSettings.mockReturnValue({ ...defaultSettings, lockStyle: 'fullscreen' })

    await lockManager.activateLock('trade-2', null, 'C:\\Broker B\\terminal64.exe')

    expect(mocks.createOverlayWindow).toHaveBeenCalledOnce()
    expect(mocks.mainWindow.hide).toHaveBeenCalledOnce()
    expect(mocks.createWidgetWindow).not.toHaveBeenCalled()
  })

  it('rejects a second active lock without retargeting the terminal', async () => {
    await lockManager.activateLock('trade-1', null, 'C:\\Broker A\\terminal64.exe')

    await expect(lockManager.activateLock('trade-2', null, 'C:\\Broker B\\terminal64.exe')).resolves.toEqual({
      success: false,
      message: 'Already locked.',
    })

    expect(mocks.killMt5).toHaveBeenCalledOnce()
    expect(mocks.killMt5).toHaveBeenCalledWith('C:\\Broker A\\terminal64.exe')
  })

  it('records release details, stops the blocker, restores MT5, and notifies the main window', async () => {
    await lockManager.activateLock('trade-1', null, 'C:\\Broker A\\terminal64.exe')

    await expect(
      lockManager.releaseLock('trade-1', 'manual_close', 'Closed by choice', true),
    ).resolves.toEqual({ success: true })

    expect(mocks.updateTrade).toHaveBeenCalledWith('trade-1', expect.objectContaining({
      status: 'completed',
      unlockReason: 'manual_close',
      unlockNote: 'Closed by choice',
      brokeDisc: true,
      unlockedAt: expect.any(Number),
    }))
    expect(mocks.stopMt5Blocker).toHaveBeenCalledOnce()
    expect(mocks.destroyWidgetWindow).toHaveBeenCalledOnce()
    expect(mocks.launchMt5).toHaveBeenCalledOnce()
    expect(mocks.clearMt5LockTarget).toHaveBeenCalledOnce()
    expect(mocks.mainWindow.show).toHaveBeenCalledOnce()
    expect(mocks.mainWindow.focus).toHaveBeenCalledOnce()
    expect(mocks.mainWindow.webContents.send).toHaveBeenCalledWith('lock:released')
    expect(lockManager.getLockState().isLocked).toBe(false)
  })

  it('does not attempt to release a lock when no lock is active', async () => {
    await expect(
      lockManager.releaseLock('trade-1', 'manual_close', '', false),
    ).resolves.toEqual({ success: false })

    expect(mocks.updateTrade).not.toHaveBeenCalled()
    expect(mocks.launchMt5).not.toHaveBeenCalled()
  })

  it('auto-releases a trade at its scheduled time', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-15T00:00:00.000Z'))
    const scheduledUnlockAt = Date.now() + 1000
    await lockManager.activateLock('trade-1', scheduledUnlockAt, 'C:\\Broker A\\terminal64.exe')

    await vi.advanceTimersByTimeAsync(1000)

    expect(mocks.updateTrade).toHaveBeenCalledWith('trade-1', expect.objectContaining({
      status: 'completed',
      unlockReason: 'auto_timer',
      unlockNote: 'Auto-unlock at scheduled time.',
      brokeDisc: false,
    }))
    expect(mocks.launchMt5).toHaveBeenCalledOnce()
    expect(lockManager.getLockState().isLocked).toBe(false)
    vi.useRealTimers()
  })

  it('broadcasts each tick while the unlock countdown runs', async () => {
    vi.useFakeTimers()
    const countdown = lockManager.runUnlockCountdown(2)

    await vi.advanceTimersByTimeAsync(2000)
    await countdown

    expect(mocks.broadcastToOverlays).toHaveBeenNthCalledWith(1, 'lock:countdown-tick', 1)
    expect(mocks.broadcastToOverlays).toHaveBeenNthCalledWith(2, 'lock:countdown-tick', 0)
    vi.useRealTimers()
  })
})
