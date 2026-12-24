import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppSettings } from '../../electron/types'

const mocks = vi.hoisted(() => ({
  clearMt5LockTarget: vi.fn(),
  killMt5: vi.fn(),
  getMt5DisplayBounds: vi.fn(),
  getActiveTrade: vi.fn(),
  launchMt5: vi.fn(),
  startMt5Blocker: vi.fn(),
  stopMt5Blocker: vi.fn(),
  createOverlayWindow: vi.fn(),
  destroyOverlayWindow: vi.fn(),
  createWidgetWindow: vi.fn(),
  destroyWidgetWindow: vi.fn(),
  destroyTimerWindow: vi.fn(),
  createJournalWindow: vi.fn(),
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
  getMt5DisplayBounds: mocks.getMt5DisplayBounds,
  launchMt5: mocks.launchMt5,
  startMt5Blocker: mocks.startMt5Blocker,
  stopMt5Blocker: mocks.stopMt5Blocker,
}))

vi.mock('../../electron/main', () => ({
  createOverlayWindow: mocks.createOverlayWindow,
  destroyOverlayWindow: mocks.destroyOverlayWindow,
  createWidgetWindow: mocks.createWidgetWindow,
  destroyWidgetWindow: mocks.destroyWidgetWindow,
  destroyTimerWindow: mocks.destroyTimerWindow,
  createJournalWindow: mocks.createJournalWindow,
  getMainWindow: mocks.getMainWindow,
  broadcastToOverlays: mocks.broadcastToOverlays,
}))

vi.mock('../../electron/db', () => ({
  updateTrade: mocks.updateTrade,
  getActiveTrade: mocks.getActiveTrade,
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
    mocks.getMt5DisplayBounds.mockResolvedValue(null)
    mocks.getActiveTrade.mockReturnValue(null)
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

  it('finds the display MT5 is on before closing it', async () => {
    const bounds = { x: 2500, y: 400, width: 800, height: 600 }
    mocks.getSettings.mockReturnValue({ ...defaultSettings, lockStyle: 'fullscreen' })
    mocks.getMt5DisplayBounds.mockResolvedValue(bounds)

    await lockManager.activateLock('trade-2', null, 'C:\\Broker B\\terminal64.exe')

    expect(mocks.createOverlayWindow).toHaveBeenCalledWith(bounds)
    expect(mocks.getMt5DisplayBounds.mock.invocationCallOrder[0])
      .toBeLessThan(mocks.killMt5.mock.invocationCallOrder[0])
  })

  it('rejects a second lock while the first is still starting', async () => {
    const results = await Promise.all([
      lockManager.activateLock('trade-1', null, 'C:\\Broker A\\terminal64.exe'),
      lockManager.activateLock('trade-2', null, 'C:\\Broker B\\terminal64.exe'),
    ])
    expect(results.map(result => result.success)).toEqual([true, false])
    expect(lockManager.getLockState().tradeId).toBe('trade-1')
  })

  it('rejects an auto-unlock time in the past', async () => {
    await expect(lockManager.activateLock('trade-1', Date.now() - 1000, 'x')).resolves.toMatchObject({ success: false })
    expect(mocks.killMt5).not.toHaveBeenCalled()
  })

  it('waits for an auto-unlock further away than a single timer allows', async () => {
    vi.useFakeTimers()
    const day = 24 * 60 * 60 * 1000
    await lockManager.activateLock('trade-1', Date.now() + 40 * day, 'x')

    await vi.advanceTimersByTimeAsync(39 * day)
    expect(lockManager.getLockState().isLocked).toBe(true)
    await vi.advanceTimersByTimeAsync(day)
    expect(lockManager.getLockState().isLocked).toBe(false)
  })

  describe('after a restart', () => {
    const saved = { id: 'trade-1', status: 'active', unlockScheduledAt: null, mt5InstancePath: 'C:\\Broker A\\terminal64.exe' }

    it('locks the active trade again', async () => {
      mocks.getActiveTrade.mockReturnValue(saved)
      await lockManager.resumeLock()

      expect(mocks.killMt5).toHaveBeenCalledWith(saved.mt5InstancePath)
      expect(mocks.startMt5Blocker).toHaveBeenCalledOnce()
      expect(lockManager.isLockActive('trade-1')).toBe(true)
    })

    it('does nothing without an active trade', async () => {
      await lockManager.resumeLock()
      expect(mocks.killMt5).not.toHaveBeenCalled()
    })

    it('completes a trade whose auto-unlock time has passed', async () => {
      mocks.getActiveTrade.mockReturnValue({ ...saved, unlockScheduledAt: Date.now() - 1000 })
      await lockManager.resumeLock()

      expect(lockManager.getLockState().isLocked).toBe(false)
      expect(mocks.killMt5).not.toHaveBeenCalled()
      expect(mocks.updateTrade).toHaveBeenCalledWith('trade-1',
        expect.objectContaining({ status: 'completed', unlockReason: 'auto_timer' }))
      expect(mocks.createJournalWindow).toHaveBeenCalledWith('trade-1', 'auto_timer', null)
    })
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

  it('opens the journal prompt after the lock windows have closed', async () => {
    await lockManager.activateLock('trade-1', null, 'C:\\Broker A\\terminal64.exe')
    await lockManager.releaseLock('trade-1', 'sl_hit', '', false, -12.5)

    expect(mocks.createJournalWindow).toHaveBeenCalledExactlyOnceWith('trade-1', 'sl_hit', -12.5)
    expect(mocks.createJournalWindow.mock.invocationCallOrder[0])
      .toBeGreaterThan(mocks.destroyWidgetWindow.mock.invocationCallOrder[0])
  })

  it('releases once when two releases overlap, and ignores other trades', async () => {
    await lockManager.activateLock('trade-1', null, 'C:\\Broker A\\terminal64.exe')

    await expect(lockManager.releaseLock('trade-2', 'manual_close', '', false)).resolves.toEqual({ success: false })
    const results = await Promise.all([
      lockManager.releaseLock('trade-1', 'tp_hit', '', false),
      lockManager.releaseLock('trade-1', 'manual_close', '', true),
    ])

    expect(results).toEqual([{ success: true }, { success: false }])
    expect(mocks.updateTrade).toHaveBeenCalledOnce()
    expect(mocks.createJournalWindow).toHaveBeenCalledOnce()
  })

  it('still unlocks when MT5 cannot be relaunched', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    mocks.launchMt5.mockRejectedValue(new Error('spawn failed'))
    await lockManager.activateLock('trade-1', null, 'C:\\Broker A\\terminal64.exe')

    await expect(lockManager.releaseLock('trade-1', 'manual_close', '', false)).resolves.toEqual({ success: true })
    expect(lockManager.getLockState().isLocked).toBe(false)
    expect(mocks.clearMt5LockTarget).toHaveBeenCalledOnce()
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
