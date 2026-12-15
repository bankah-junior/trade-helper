import { describe, expect, it } from 'vitest'
import { createMt5LockTarget, selectMt5Instances } from '../../electron/mt5LockTarget'
import type { Mt5Instance } from '../../electron/mt5LockTarget'

const runningInstances: Mt5Instance[] = [
  { pid: 101, executablePath: 'C:\\Brokers\\Alpha\\terminal64.exe' },
  { pid: 202, executablePath: 'C:\\Brokers\\Beta\\terminal64.exe' },
]

describe('MT5 lock target', () => {
  it('refuses trade-instance scope when the trade has no terminal identity', () => {
    expect(createMt5LockTarget('trade-instance', 'terminal64.exe', runningInstances, null, 'win32')).toBeNull()
    expect(createMt5LockTarget('trade-instance', 'terminal64.exe', runningInstances, '  ', 'win32')).toBeNull()
  })

  it('selects only the trade terminal, normalizing Windows paths and case', () => {
    const target = createMt5LockTarget(
      'trade-instance',
      'terminal64.exe',
      runningInstances,
      'c:/brokers/alpha/TERMINAL64.exe',
      'win32',
    )

    expect(target).not.toBeNull()
    expect(selectMt5Instances(runningInstances, target!, 'win32')).toEqual([runningInstances[0]])
    expect(target?.restorePaths).toEqual(['c:\\brokers\\alpha\\TERMINAL64.exe'])
  })

  it('captures every matching terminal for all-instances mode and release', () => {
    const target = createMt5LockTarget('all-instances', 'terminal64.exe', runningInstances, null, 'win32')

    expect(target?.restorePaths).toEqual(runningInstances.map(instance => instance.executablePath))
    expect(selectMt5Instances(runningInstances, target!, 'win32')).toEqual(runningInstances)
    expect(target?.processName).toBe('terminal64.exe')
  })

  it('keeps the original terminal target for later management and release operations', () => {
    const target = createMt5LockTarget(
      'trade-instance',
      'terminal64.exe',
      runningInstances,
      runningInstances[0].executablePath,
      'win32',
    )!
    const laterInstances = [runningInstances[1]]

    expect(selectMt5Instances(laterInstances, target, 'win32')).toEqual([])
    expect(target.restorePaths).toEqual([runningInstances[0].executablePath])
    expect(target.scope).toBe('trade-instance')
  })

  it('deduplicates all-instance restore paths without losing case-insensitive matches', () => {
    const instances = [
      ...runningInstances,
      { pid: 303, executablePath: 'c:\\brokers\\alpha\\TERMINAL64.EXE' },
    ]
    const target = createMt5LockTarget('all-instances', 'terminal64.exe', instances, null, 'win32')

    expect(target?.restorePaths).toHaveLength(2)
    expect(selectMt5Instances(instances, target!, 'win32')).toEqual(instances)
  })
})
