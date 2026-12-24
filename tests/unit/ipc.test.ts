import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = (event: unknown, ...args: unknown[]) => unknown

const h = vi.hoisted(() => ({
  handlers: {} as Record<string, Handler>,
  bridge: (_args: string[]): unknown => ({ error: 'MT5 is closed' }),
  bridgeCalls: [] as string[][],
  trade: {} as Record<string, unknown>,
  settings: {} as Record<string, unknown>,
  timerOpen: false,
  overlayOpen: false,
  blocking: false,
  createJournalWindow: vi.fn(),
  showWidgetWindow: vi.fn(),
  launchMt5: vi.fn(),
  launchHiddenMt5: vi.fn(),
  createDetectionWindow: vi.fn(),
  updateDetectionWindow: vi.fn(),
  bridgeDelay: 0,
}))

vi.mock('electron', () => ({
  ipcMain: { handle: (name: string, handler: Handler) => { h.handlers[name] = handler } },
  app: { isPackaged: false, quit: vi.fn() },
  shell: { beep: vi.fn() },
  BrowserWindow: {},
}))
vi.mock('child_process', () => ({
  exec: vi.fn(),
  execFile: (_file: string, args: string[], _options: unknown, done: (error: null, stdout: string, stderr: string) => void) => {
    h.bridgeCalls.push(args.slice(1))
    const reply = () => done(null, JSON.stringify(h.bridge(args.slice(1))), '')
    if (h.bridgeDelay) setTimeout(reply, h.bridgeDelay)
    else reply()
  },
}))
vi.mock('../../electron/priceFeed', () => ({ stopBiQuoteFeed: vi.fn(), subscribeToBiQuote: vi.fn() }))
vi.mock('../../electron/db', () => ({
  getSettings: () => h.settings,
  getActiveTrade: () => h.trade.status === 'active' ? h.trade : null,
  getAllTrades: () => [h.trade],
  setSettings: (patch: object) => { Object.assign(h.settings, patch) },
  updateTrade: (_id: string, patch: object) => { Object.assign(h.trade, patch) },
}))
vi.mock('../../electron/processManager', () => ({
  killMt5: vi.fn(async () => ({ success: true, message: '' })),
  launchMt5: h.launchMt5,
  launchHiddenMt5: h.launchHiddenMt5,
  startMt5Blocker: () => { h.blocking = true },
  stopMt5Blocker: () => { h.blocking = false },
  clearMt5LockTarget: vi.fn(),
  isMt5Running: vi.fn(),
  getMt5DisplayBounds: vi.fn(async () => null),
  listMt5Instances: vi.fn(async () => [{ pid: 1, executablePath: 'C:\\Broker\\terminal64.exe' }]),
}))
vi.mock('../../electron/main', () => ({
  getMainWindow: () => null,
  getTimerWindow: () => h.timerOpen ? { webContents: { send: vi.fn() } } : null,
  createTimerWindow: () => { h.timerOpen = true },
  destroyTimerWindow: () => { h.timerOpen = false },
  createOverlayWindow: () => { h.overlayOpen = true },
  destroyOverlayWindow: () => { h.overlayOpen = false },
  createWidgetWindow: vi.fn(), destroyWidgetWindow: vi.fn(),
  showWidgetWindow: h.showWidgetWindow, hideWidgetWindow: vi.fn(),
  createDetectionWindow: h.createDetectionWindow, updateDetectionWindow: h.updateDetectionWindow,
  closeDetectionWindow: vi.fn(),
  resizeWidgetWindow: vi.fn(), broadcastToOverlays: vi.fn(),
  createJournalWindow: h.createJournalWindow,
}))

describe('lock IPC', () => {
  let lock: typeof import('../../electron/lockManager')
  const isLocked = () => lock.getLockState().isLocked

  beforeEach(async () => {
    vi.useFakeTimers()
    vi.resetModules()
    vi.clearAllMocks()
    h.launchMt5.mockResolvedValue({ success: true, message: '' })
    h.bridge = () => ({ error: 'MT5 is closed' })
    h.launchHiddenMt5.mockResolvedValue(undefined)
    h.updateDetectionWindow.mockReturnValue(false)
    h.bridgeCalls = []
    h.bridgeDelay = 0
    vi.spyOn(console, 'error').mockImplementation(() => {})
    h.timerOpen = h.overlayOpen = h.blocking = false
    h.settings = {
      blockedApps: [], lockStyle: 'widget', showWidget: true, pythonPath: 'python',
      managementCountdownSeconds: 30, unlockCountdownSeconds: 1,
    }
    h.trade = {
      id: 'trade-1', ticket: 7, status: 'active', symbol: 'EURUSD', direction: 'BUY',
      entryPrice: 1.1, stopLoss: 1.09, takeProfit: 1.12, priceAlertMode: 'none',
      mt5InstancePath: 'C:\\Broker\\terminal64.exe',
    }
    const ipc = await import('../../electron/ipc')
    lock = await import('../../electron/lockManager')
    // Set up as a fresh start with no lock to resume
    h.trade.status = 'completed'
    ipc.setupIpcHandlers()
    h.trade.status = 'active'
  })

  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

  describe('automatic close detection', () => {
    const checks = () => h.bridgeCalls.filter(args => args[0] === 'check_closed').length
    const closed = { closed: true, reason: 'tp_hit', profit: 20 }

    it.each([
      ['the check fails', { error: 'No IPC connection' }],
      ['MT5 cannot confirm the close', { closed: false, reason: null, profit: null }],
    ])('stays locked and tries again when %s', async (_name, answer) => {
      h.bridge = () => answer
      await lock.activateLock('trade-1', null)
      await vi.advanceTimersByTimeAsync(150_000)

      expect(checks()).toBe(2)
      expect(isLocked()).toBe(true)
      expect(h.blocking).toBe(true)
    })

    it('keeps blocking when the hidden terminal cannot start', async () => {
      h.launchHiddenMt5.mockRejectedValue(new Error('spawn failed'))
      await lock.activateLock('trade-1', null)
      await vi.advanceTimersByTimeAsync(65_000)

      expect(h.launchHiddenMt5).toHaveBeenCalledOnce()
      expect(isLocked()).toBe(true)
      expect(h.blocking).toBe(true)
    })

    it('releases a confirmed close and passes the profit to the journal', async () => {
      h.bridge = () => closed
      await lock.activateLock('trade-1', null)
      await vi.advanceTimersByTimeAsync(65_000)

      expect(h.launchHiddenMt5).toHaveBeenCalledExactlyOnceWith('C:\\Broker\\terminal64.exe')
      expect(h.bridgeCalls).toContainEqual(
        ['check_closed', '7', '1.1', 'BUY', 'EURUSD', '15', '--terminal', 'C:\\Broker\\terminal64.exe'])
      expect(isLocked()).toBe(false)
      expect(h.blocking).toBe(false)
      expect(h.trade).toMatchObject({ status: 'completed', unlockReason: 'tp_hit', brokeDisc: false })
      expect(h.createJournalWindow).toHaveBeenCalledExactlyOnceWith('trade-1', 'tp_hit', 20)
    })

    it('pauses the blocker only during a check, about once a minute', async () => {
      h.bridge = () => ({ closed: false, reason: null, profit: null })
      h.bridgeDelay = 12_000
      await lock.activateLock('trade-1', null)

      await vi.advanceTimersByTimeAsync(55_000)
      expect(checks()).toBe(0)
      expect(h.blocking).toBe(true)

      await vi.advanceTimersByTimeAsync(15_000)
      expect(checks()).toBe(1)
      expect(h.blocking).toBe(false)

      await vi.advanceTimersByTimeAsync(5_000)
      expect(h.blocking).toBe(true)

      await vi.advanceTimersByTimeAsync(50_000)
      expect(checks()).toBe(1)
    })

    it('does not block MT5 again when the lock is released during a check', async () => {
      h.bridge = () => closed
      h.bridgeDelay = 12_000
      await lock.activateLock('trade-1', null)
      await vi.advanceTimersByTimeAsync(65_000)
      expect(h.blocking).toBe(false)
      await lock.releaseLock('trade-1', 'manual_close', '', false)
      await vi.advanceTimersByTimeAsync(20_000)

      expect(h.blocking).toBe(false)
      expect(h.trade.unlockReason).toBe('manual_close')
      expect(h.createJournalWindow).toHaveBeenCalledOnce()
    })

    it('lets a management request join the check already under way', async () => {
      h.bridge = () => ({ closed: false, open: true, reason: null, profit: 5 })
      h.bridgeDelay = 12_000
      await lock.activateLock('trade-1', null)
      await vi.advanceTimersByTimeAsync(65_000)
      const request = h.handlers['management:start'](null, 'breakeven')
      await vi.advanceTimersByTimeAsync(12_000)

      await expect(request).resolves.toEqual({ success: true })
      expect(checks()).toBe(1)
      expect(h.timerOpen).toBe(true)
      expect(h.blocking).toBe(false)
    })
  })

  describe('management window', () => {
    const manage = () => h.handlers['management:start'](null, 'breakeven')
    const open = (profit: number) => ({ closed: false, open: true, reason: null, profit })

    beforeEach(() => { h.bridge = () => open(5) })

    it.each([
      ['the check fails', { error: 'No IPC connection' }, 'No IPC connection'],
      ['MT5 cannot find the trade', { closed: false, open: false, reason: null, profit: null }, 'could not confirm'],
      ['the trade is losing', open(-5), 'must be in profit'],
      ['the trade is flat', open(0), 'must be in profit'],
    ])('keeps MT5 blocked when %s', async (_name, answer, message) => {
      h.bridge = () => answer
      await lock.activateLock('trade-1', null)

      await expect(manage()).resolves.toEqual({ success: false, error: expect.stringContaining(message) })
      expect(h.blocking).toBe(true)
      expect(h.launchMt5).not.toHaveBeenCalled()
    })

    it('releases the lock instead when the trade has already closed', async () => {
      h.bridge = () => ({ closed: true, open: false, reason: 'sl_hit', profit: -8 })
      await lock.activateLock('trade-1', null)

      await expect(manage()).resolves.toMatchObject({ success: false })
      expect(isLocked()).toBe(false)
      expect(h.createJournalWindow).toHaveBeenCalledExactlyOnceWith('trade-1', 'sl_hit', -8)
    })

    it('blocks MT5 again when the window ends', async () => {
      await lock.activateLock('trade-1', null)
      await expect(manage()).resolves.toEqual({ success: true })
      await vi.advanceTimersByTimeAsync(1_000)
      expect(h.blocking).toBe(false)
      expect(h.timerOpen).toBe(true)

      await vi.advanceTimersByTimeAsync(30_000)
      expect(h.blocking).toBe(true)
      expect(h.timerOpen).toBe(false)
      expect(h.showWidgetWindow).toHaveBeenCalledOnce()
    })

    it.each(['widget', 'fullscreen'])('leaves MT5 usable when the lock is released during it (%s)', async lockStyle => {
      h.settings.lockStyle = lockStyle
      await lock.activateLock('trade-1', Date.now() + 10_000)
      await manage()
      await vi.advanceTimersByTimeAsync(60_000)

      expect(isLocked()).toBe(false)
      expect(h.blocking).toBe(false)
      expect(h.timerOpen).toBe(false)
      expect(h.overlayOpen).toBe(false)
      expect(h.showWidgetWindow).not.toHaveBeenCalled()
    })

    it('does not block MT5 when released while the terminal is still launching', async () => {
      await lock.activateLock('trade-1', null)
      let finishLaunch = (_result: object) => {}
      h.launchMt5.mockReturnValueOnce(new Promise(resolve => { finishLaunch = resolve }))
      await manage()
      await lock.releaseLock('trade-1', 'auto_timer', '', false)
      finishLaunch({ success: false, message: 'failed' })
      await vi.advanceTimersByTimeAsync(60_000)

      expect(h.blocking).toBe(false)
      expect(h.timerOpen).toBe(false)
    })

    it('allows only one window at a time, and another once it ends', async () => {
      await lock.activateLock('trade-1', null)
      await manage()
      await expect(manage()).resolves.toMatchObject({ success: false })
      await vi.advanceTimersByTimeAsync(31_000)
      await expect(manage()).resolves.toEqual({ success: true })
    })

    it('can be retried after the profit check refuses it', async () => {
      await lock.activateLock('trade-1', null)
      h.bridge = () => open(-5)
      await expect(manage()).resolves.toMatchObject({ success: false })
      h.bridge = () => open(5)
      await expect(manage()).resolves.toEqual({ success: true })
    })
  })

  it.each([[true, true], [false, false], [undefined, false]])(
    'records the discipline answer from a manual unlock (%s)', async (answer, expected) => {
      await lock.activateLock('trade-1', null)
      const release = h.handlers['lock:release'](null, 'trade-1', 'manual_close', 'A written reason', answer)
      await vi.advanceTimersByTimeAsync(1_000)

      await expect(release).resolves.toEqual({ success: true })
      expect(h.trade).toMatchObject({ unlockReason: 'manual_close', brokeDisc: expected })
    })

  describe('position detection', () => {
    const position = { ticket: 7, symbol: 'EURUSD', entryPrice: 1.1, stopLoss: 0, takeProfit: 0 }

    async function poll(...positions: object[]) {
      h.bridge = () => positions
      await vi.advanceTimersByTimeAsync(5_000)
    }

    beforeEach(() => { h.trade.status = 'completed' })

    it('announces a new position, but not ones already open at startup', async () => {
      await poll(position)
      expect(h.createDetectionWindow).not.toHaveBeenCalled()
      await poll(position, { ...position, ticket: 8 })
      expect(h.createDetectionWindow).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ ticket: 8 }), false)
    })

    it.each([
      ['a stop loss is added', {}, { stopLoss: 1.09 }, true],
      ['a take profit is added', {}, { takeProfit: 1.12 }, true],
      ['a take profit is added after the stop loss', { stopLoss: 1.09 }, { stopLoss: 1.09, takeProfit: 1.12 }, true],
      ['a take profit is moved', { takeProfit: 1.12 }, { takeProfit: 1.13 }, true],
      ['a stop loss is moved', { stopLoss: 1.09 }, { stopLoss: 1.095 }, false],
      ['a take profit is removed', { takeProfit: 1.12 }, {}, false],
      ['only the profit changes', { profit: 1 }, { profit: 2 }, false],
    ])('when %s', async (_name, before, after, announced) => {
      await poll({ ...position, ...before })
      await poll({ ...position, ...after })
      await poll({ ...position, ...after })

      expect(h.createDetectionWindow).toHaveBeenCalledTimes(announced ? 1 : 0)
      if (announced) {
        expect(h.createDetectionWindow).toHaveBeenCalledWith(expect.objectContaining(after), true)
      }
    })

    it('refreshes a popup that is already open instead of opening another', async () => {
      h.updateDetectionWindow.mockReturnValue(true)
      await poll({ ...position, stopLoss: 1.09 })
      await poll({ ...position, stopLoss: 1.095, takeProfit: 1.12 })

      expect(h.updateDetectionWindow).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ stopLoss: 1.095, takeProfit: 1.12 }))
      expect(h.createDetectionWindow).not.toHaveBeenCalled()
    })
  })

  it('holds lock settings during a lock but still saves the others', async () => {
    const save = (patch: object) => h.handlers['settings:set'](null, patch)
    await lock.activateLock('trade-1', null)

    expect(save({ unlockCountdownSeconds: 10, lockStyle: 'fullscreen', pythonPath: 'py' }))
      .toEqual({ success: true, message: expect.stringContaining('until the current lock ends') })
    expect(h.settings).toMatchObject({ unlockCountdownSeconds: 1, lockStyle: 'widget', pythonPath: 'py' })

    await lock.releaseLock('trade-1', 'manual_close', '', false)
    expect(save({ unlockCountdownSeconds: 10 })).toEqual({ success: true, message: undefined })
    expect(h.settings.unlockCountdownSeconds).toBe(10)
  })

  it('refuses to clear a lock that is still running', async () => {
    const clear = () => h.handlers['trade:update'](null, 'trade-1', { status: 'completed' })
    await lock.activateLock('trade-1', null)
    expect(clear()).toEqual({ success: false })
    expect(h.trade.status).toBe('active')

    await lock.releaseLock('trade-1', 'manual_close', '', false)
    h.trade.status = 'active'
    expect(clear()).toEqual({ success: true })
  })

  it('reports the lock state in a form a window can receive', async () => {
    await lock.activateLock('trade-1', Date.now() + 60_000)
    const status = await h.handlers['lock:status'](null)
    expect(status).toMatchObject({ isLocked: true, tradeId: 'trade-1' })
    expect(() => structuredClone(status)).not.toThrow()
  })
})
