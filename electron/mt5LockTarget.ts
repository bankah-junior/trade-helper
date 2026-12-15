import path from 'path'
import type { Mt5LockScope } from './types'

export interface Mt5Instance {
  pid: number
  executablePath: string
}

export interface Mt5LockTarget {
  scope: Mt5LockScope
  processName: string
  instancePath: string | null
  restorePaths: string[]
}

function normalizePath(filePath: string, platform: NodeJS.Platform): string {
  return platform === 'win32'
    ? path.win32.normalize(filePath)
    : path.posix.normalize(filePath)
}

function pathKey(filePath: string, platform: NodeJS.Platform): string {
  const normalized = normalizePath(filePath, platform)
  return platform === 'win32' ? normalized.toLowerCase() : normalized
}

export function createMt5LockTarget(
  scope: Mt5LockScope,
  processName: string,
  runningInstances: Mt5Instance[],
  instancePath?: string | null,
  platform: NodeJS.Platform = process.platform,
): Mt5LockTarget | null {
  if (scope === 'all-instances') {
    const restorePaths = new Map<string, string>()
    for (const instance of runningInstances) {
      restorePaths.set(pathKey(instance.executablePath, platform), instance.executablePath)
    }
    return {
      scope,
      processName,
      instancePath: null,
      restorePaths: [...restorePaths.values()],
    }
  }

  if (!instancePath?.trim()) return null
  const normalizedPath = normalizePath(instancePath.trim(), platform)
  return {
    scope,
    processName,
    instancePath: normalizedPath,
    restorePaths: [normalizedPath],
  }
}

export function selectMt5Instances(
  instances: Mt5Instance[],
  target: Mt5LockTarget,
  platform: NodeJS.Platform = process.platform,
): Mt5Instance[] {
  if (target.scope === 'all-instances') return instances
  if (!target.instancePath) return []
  const targetPath = pathKey(target.instancePath, platform)
  return instances.filter(instance => pathKey(instance.executablePath, platform) === targetPath)
}
