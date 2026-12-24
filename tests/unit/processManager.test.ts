import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Callback = (error: Error | null, result?: { stdout: string }) => void

const terminal = 'C:\\Broker\\terminal64.exe'
const h = vi.hoisted(() => ({
  running: [] as number[],
  log: [] as string[],
  nextPid: 1,
  pendingScan: null as null | (() => void),
  holdScans: false,
  failScans: false,
}))

vi.mock('../../electron/db', () => ({
  getSettings: () => ({ mt5ProcessName: 'terminal64.exe', mt5LockScope: 'trade-instance' }),
}))
// No real process is listed, started, or stopped
vi.mock('child_process', () => ({
  exec: vi.fn(),
  execFile: (file: string, args: string[], _options: object, done: Callback) => {
    if (file === 'taskkill.exe') {
      h.running = h.running.filter(pid => pid !== Number(args[2]))
      h.log.push('kill')
      done(null, { stdout: '' })
      return
    }
    if (h.failScans) { done(new Error('scan timed out')); return }
    const reply = () => done(null, {
      stdout: JSON.stringify(h.running.map(ProcessId => ({ ProcessId, ExecutablePath: terminal }))),
    })
    if (h.holdScans) h.pendingScan = reply
    else reply()
  },
  spawn: (_file: string, _args: string[], options: { windowsHide?: boolean }) => {
    h.running.push(h.nextPid++)
    h.log.push(options.windowsHide ? 'launch hidden' : 'launch visible')
    const child = Object.assign(new EventEmitter(), { unref: vi.fn() })
    queueMicrotask(() => child.emit('spawn'))
    return child
  },
}))

// Uses the Windows process commands
describe.skipIf(process.platform !== 'win32')('MT5 process control during a lock', () => {
  let manager: typeof import('../../electron/processManager')

  beforeEach(async () => {
    vi.useFakeTimers()
    vi.resetModules()
    Object.assign(h, { running: [], log: [], pendingScan: null, holdScans: false, failScans: false })
    manager = await import('../../electron/processManager')
    await manager.killMt5(terminal)
  })

  afterEach(() => {
    manager.stopMt5Blocker()
    vi.useRealTimers()
  })

  it('reports a failed scan and forgets that terminal', async () => {
    manager.clearMt5LockTarget()
    h.failScans = true
    await expect(manager.killMt5('C:\\Other\\terminal64.exe')).resolves.toMatchObject({
      success: false, message: expect.stringContaining('scan timed out'),
    })

    h.failScans = false
    h.running = [50]
    await manager.killMt5(terminal)
    expect(h.running).toEqual([])
  })

  it('replaces a hidden terminal with a visible one', async () => {
    await manager.launchHiddenMt5(terminal)
    await manager.launchMt5()

    expect(h.log).toEqual(['launch hidden', 'kill', 'launch visible'])
    expect(h.running).toHaveLength(1)
  })

  it('leaves a visible terminal running when launching again', async () => {
    await manager.launchMt5()
    await manager.launchMt5()

    expect(h.log).toEqual(['launch visible', 'launch visible'])
  })

  it('closes the hidden terminal as soon as blocking resumes', async () => {
    await manager.launchHiddenMt5(terminal)
    manager.startMt5Blocker()
    await vi.advanceTimersByTimeAsync(0)

    expect(h.running).toEqual([])
  })

  it('does not close a terminal when the blocker was paused during its scan', async () => {
    h.holdScans = true
    manager.startMt5Blocker()
    manager.stopMt5Blocker()
    await manager.launchHiddenMt5(terminal)
    h.pendingScan?.()
    await vi.advanceTimersByTimeAsync(0)

    expect(h.pendingScan).not.toBeNull()
    expect(h.running).toHaveLength(1)
  })
})
