/**
 * MT5 process control.
 *
 * A lock targets either the terminal instance that supplied the trade or
 * every process matching the configured MT5 process name.
 */

import { exec, execFile, spawn } from 'child_process'
import { promisify } from 'util'
import { getSettings } from './db'
import { createMt5LockTarget, selectMt5Instances } from './mt5LockTarget'
import type { Mt5Instance, Mt5LockTarget } from './mt5LockTarget'

const execAsync = promisify(exec)
const execFileAsync = promisify(execFile)

let lockTarget: Mt5LockTarget | null = null
let blockerTimer: ReturnType<typeof setInterval> | null = null
let blockerBusy = false
// True while a terminal started for a background trade check may still be running
let hiddenTerminal = false

function processBaseName(processName: string): string {
  return processName.replace(/^.*[\\/]/, '')
}

function encodePowerShell(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64')
}

export async function listMt5Instances(processName = getSettings().mt5ProcessName): Promise<Mt5Instance[]> {
  const name = processBaseName(processName)

  if (process.platform === 'win32') {
    const script = `
      $targetName = [Environment]::GetEnvironmentVariable('TRADE_HELPER_MT5_NAME')
      Get-CimInstance Win32_Process |
        Where-Object { $_.Name -ieq $targetName -and $_.ExecutablePath } |
        Select-Object ProcessId, ExecutablePath |
        ConvertTo-Json -Compress
    `
    const { stdout } = await execFileAsync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-EncodedCommand', encodePowerShell(script),
    ], {
      timeout: 5000,
      env: { ...process.env, TRADE_HELPER_MT5_NAME: name },
    })
    if (!stdout.trim()) return []
    const parsed: unknown = JSON.parse(stdout)
    const rows = Array.isArray(parsed) ? parsed : [parsed]
    return rows.flatMap((row): Mt5Instance[] => {
      if (!row || typeof row !== 'object') return []
      const item = row as { ProcessId?: number; ExecutablePath?: string }
      if (typeof item.ProcessId !== 'number' || typeof item.ExecutablePath !== 'string') return []
      return [{ pid: item.ProcessId, executablePath: item.ExecutablePath }]
    })
  }

  try {
    const { stdout } = await execFileAsync('pgrep', ['-x', name.replace(/\.exe$/i, '')], { timeout: 3000 })
    const pids = stdout.trim().split(/\s+/).filter(Boolean).map(Number)
    const instances = await Promise.all(pids.map(async pid => {
      try {
        const { stdout: executablePath } = await execFileAsync('readlink', ['-f', `/proc/${pid}/exe`], { timeout: 2000 })
        return { pid, executablePath: executablePath.trim() }
      } catch {
        return null
      }
    }))
    return instances.filter((instance): instance is Mt5Instance =>
      instance !== null && instance.executablePath.length > 0
    )
  } catch {
    return []
  }
}

export async function getMt5Pid(): Promise<number | null> {
  return (await listMt5Instances())[0]?.pid ?? null
}

export async function isMt5Running(): Promise<boolean> {
  return (await listMt5Instances()).length > 0
}

async function terminateProcesses(processes: Mt5Instance[]): Promise<{ success: boolean; message: string }> {
  const failures: string[] = []
  for (const instance of processes) {
    try {
      if (process.platform === 'win32') {
        await execFileAsync('taskkill.exe', ['/F', '/PID', String(instance.pid)], { timeout: 5000 })
      } else {
        process.kill(instance.pid, 'SIGKILL')
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (!/no such process|not found|already exited/i.test(message)) failures.push(`${instance.pid}: ${message}`)
    }
  }
  return failures.length
    ? { success: false, message: `Could not stop MT5 process(es): ${failures.join('; ')}` }
    : { success: true, message: processes.length
      ? `Stopped ${processes.length} MT5 instance process(es).`
      : 'The selected MT5 instance was not running.' }
}

async function createLockTarget(instancePath?: string | null): Promise<Mt5LockTarget | null> {
  if (lockTarget) return lockTarget
  const { mt5LockScope, mt5ProcessName } = getSettings()
  const runningInstances = mt5LockScope === 'all-instances'
    ? await listMt5Instances(mt5ProcessName)
    : []
  lockTarget = createMt5LockTarget(
    mt5LockScope,
    mt5ProcessName,
    runningInstances,
    instancePath,
  )
  return lockTarget
}

export async function killMt5(instancePath?: string | null): Promise<{ success: boolean; message: string }> {
  let target: Mt5LockTarget | null
  try {
    target = await createLockTarget(instancePath)
  } catch (error) {
    return {
      success: false,
      message: `Could not check for running MT5 terminals: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
  if (!target) {
    return {
      success: false,
      message: 'Cannot identify the MT5 instance for this trade. Re-import the position or choose “All instances” in Settings.',
    }
  }

  try {
    const processes = await listMt5Instances(target.processName)
    const result = await terminateProcesses(selectMt5Instances(processes, target))
    if (!result.success) lockTarget = null
    return result
  } catch (error) {
    // Forget the target, or the next lock would act on this trade's terminal
    lockTarget = null
    return {
      success: false,
      message: `Could not check for running MT5 terminals: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
}

async function enforceMt5Blocker(): Promise<void> {
  if (blockerBusy || !lockTarget) return
  blockerBusy = true
  try {
    const processes = await listMt5Instances(lockTarget.processName)
    // The blocker may have been paused or stopped during the scan
    if (!blockerTimer || !lockTarget) return
    const targets = selectMt5Instances(processes, lockTarget)
    const result = await terminateProcesses(targets)
    if (result.success) hiddenTerminal = false
    else console.error(result.message)
  } catch (error) {
    console.error('Could not inspect MT5 processes while lock is active:', error)
  } finally {
    blockerBusy = false
  }
}

export function startMt5Blocker() {
  if (blockerTimer) return
  if (!lockTarget) {
    console.error('Cannot start the MT5 blocker before selecting a lock target.')
    return
  }
  blockerTimer = setInterval(() => { void enforceMt5Blocker() }, 1000)
  void enforceMt5Blocker()
}

export function stopMt5Blocker() {
  if (blockerTimer) { clearInterval(blockerTimer); blockerTimer = null }
  blockerBusy = false
}

export async function getMt5DisplayBounds(instancePath?: string | null): Promise<Electron.Rectangle | null> {
  if (process.platform !== 'win32') return null
  const instances = await listMt5Instances()
  const instance = instancePath
    ? instances.find(candidate => selectMt5Instances([candidate], {
        scope: 'trade-instance',
        processName: getSettings().mt5ProcessName,
        instancePath,
        restorePaths: [instancePath],
      }).length > 0)
    : instances[0]
  if (!instance) return null

  const script = `
    Add-Type @"
    using System; using System.Runtime.InteropServices;
    public class WinInfo {
      [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
      [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L,T,R,B; }
    }
"@
    $proc = Get-Process -Id $env:TRADE_HELPER_MT5_PID -ErrorAction SilentlyContinue
    if ($proc -and $proc.MainWindowHandle -ne 0) {
      $r = New-Object WinInfo+RECT
      [WinInfo]::GetWindowRect($proc.MainWindowHandle, [ref]$r) | Out-Null
      "$($r.L),$($r.T),$($r.R),$($r.B)"
    }
  `
  try {
    const { stdout } = await execFileAsync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-EncodedCommand', encodePowerShell(script),
    ], {
      timeout: 3000,
      env: { ...process.env, TRADE_HELPER_MT5_PID: String(instance.pid) },
    })
    const parts = stdout.trim().split(',').map(Number)
    if (parts.length !== 4 || parts.some(isNaN)) return null
    const [left, top, right, bottom] = parts
    return {
      x: Math.round((left + right) / 2),
      y: Math.round((top + bottom) / 2),
      width: right - left,
      height: bottom - top,
    }
  } catch {
    return null
  }
}

function launchProcess(executablePath: string, hidden = false): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(executablePath, [], { detached: true, stdio: 'ignore', windowsHide: hidden })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

async function fallbackLaunchCandidates(): Promise<string[]> {
  const { mt5ProcessName } = getSettings()
  const isFullPath = mt5ProcessName.includes('\\') || mt5ProcessName.includes('/')
  const candidates = [
    isFullPath ? mt5ProcessName : null,
    'C:\\Program Files\\MetaTrader 5\\terminal64.exe',
    'C:\\Program Files (x86)\\MetaTrader 5\\terminal64.exe',
  ].filter((candidate): candidate is string => Boolean(candidate))

  if (process.platform === 'win32') {
    const programFiles = process.env['ProgramFiles'] ?? 'C:\\Program Files'
    const programFilesX86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'
    for (const directory of [programFiles, programFilesX86]) {
      try {
        const { stdout } = await execAsync(
          `powershell -NoProfile -WindowStyle Hidden -Command "Get-ChildItem '${directory}' -Filter terminal64.exe -Recurse -Depth 2 -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName"`,
          { timeout: 5000 }
        )
        if (stdout.trim()) candidates.push(stdout.trim())
      } catch {
        // Continue through the remaining known install locations.
      }
    }
  }
  return [...new Set(candidates)]
}

/** Starts the trade's terminal without showing it, so its trade can be checked during a lock. */
export async function launchHiddenMt5(instancePath: string): Promise<void> {
  hiddenTerminal = true
  await launchProcess(instancePath, true)
}

// Launching MT5 again would only hand over to the hidden terminal, so close it first
async function closeHiddenTerminal(target: Mt5LockTarget): Promise<void> {
  if (!hiddenTerminal) return
  hiddenTerminal = false
  try {
    const processes = await listMt5Instances(target.processName)
    const result = await terminateProcesses(selectMt5Instances(processes, target))
    if (!result.success) console.error(result.message)
  } catch (error) {
    console.error('Could not close the hidden MT5 terminal:', error)
  }
}

export async function launchMt5(instancePath?: string | null): Promise<{ success: boolean; message: string }> {
  const target = lockTarget ?? await createLockTarget(instancePath)
  if (target) await closeHiddenTerminal(target)
  const targetPaths = target?.scope === 'trade-instance'
    ? target.restorePaths
    : target?.restorePaths ?? []
  const candidates = targetPaths.length ? targetPaths : await fallbackLaunchCandidates()
  const launched: string[] = []
  const failures: string[] = []

  for (const executablePath of candidates) {
    try {
      await launchProcess(executablePath)
      launched.push(executablePath)
    } catch (error) {
      failures.push(`${executablePath}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  if (launched.length) {
    return { success: true, message: `Launched ${launched.length} MT5 instance(s).` }
  }
  return {
    success: false,
    message: failures.length
      ? `Could not launch MT5: ${failures.join('; ')}`
      : 'Could not find an MT5 installation to launch. Set the full path in Settings → MT5 process name.',
  }
}

export function clearMt5LockTarget() {
  lockTarget = null
}
