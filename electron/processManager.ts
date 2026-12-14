/**
 * MT5 process control.
 *
 * Windows: uses NtSuspendProcess / NtResumeProcess via a small PowerShell
 *   snippet so MT5 stays in memory (trade stays live on broker) but the
 *   window is frozen and cannot be interacted with.
 *
 * Mac / Linux: same effect via SIGSTOP / SIGCONT.
 */

import { exec } from 'child_process'
import { promisify } from 'util'
import { getSettings } from './db'

const execAsync = promisify(exec)

// ── PID helpers ───────────────────────────────────────────────────────────────

async function getMt5Pid(): Promise<number | null> {
  const { mt5ProcessName } = getSettings()
  try {
    if (process.platform === 'win32') {
      const name = mt5ProcessName.replace(/^.*[\\/]/, '') // basename only
      const { stdout } = await execAsync(
        `tasklist /FI "IMAGENAME eq ${name}" /FO CSV /NH`
      )
      const match = stdout.match(/"[^"]+","(\d+)"/)
      return match ? parseInt(match[1], 10) : null
    } else {
      const { stdout } = await execAsync(`pgrep -x "${mt5ProcessName}"`)
      const pid = parseInt(stdout.trim(), 10)
      return isNaN(pid) ? null : pid
    }
  } catch {
    return null
  }
}

export async function isMt5Running(): Promise<boolean> {
  return (await getMt5Pid()) !== null
}

// ── Suspend ───────────────────────────────────────────────────────────────────

export async function suspendMt5(): Promise<{ success: boolean; message: string }> {
  const pid = await getMt5Pid()

  if (pid === null) {
    return { success: true, message: 'MT5 is not running — nothing to suspend.' }
  }

  try {
    if (process.platform === 'win32') {
      // NtSuspendProcess freezes all threads; the process stays in memory
      // and all open orders/SL/TP remain active on the broker.
      const ps = `
        $sig = '[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h);'
        $t = Add-Type -MemberDefinition $sig -Name NT -Namespace W -PassThru
        $h = (Get-Process -Id ${pid}).Handle
        $t::NtSuspendProcess($h)
      `
      await execAsync(`powershell -NoProfile -Command "${ps.replace(/\n/g, ' ')}"`)
    } else {
      await execAsync(`kill -STOP ${pid}`)
    }
    return { success: true, message: `MT5 suspended (PID ${pid}). Your trade is still live on the broker.` }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { success: false, message: `Could not suspend MT5: ${msg}` }
  }
}

// ── Resume ────────────────────────────────────────────────────────────────────

export async function resumeMt5(): Promise<{ success: boolean; message: string }> {
  const pid = await getMt5Pid()

  if (pid === null) {
    return { success: false, message: 'MT5 process not found. It may have been closed.' }
  }

  try {
    if (process.platform === 'win32') {
      const ps = `
        $sig = '[DllImport("ntdll.dll")] public static extern int NtResumeProcess(IntPtr h);'
        $t = Add-Type -MemberDefinition $sig -Name NTR -Namespace W -PassThru
        $h = (Get-Process -Id ${pid}).Handle
        $t::NtResumeProcess($h)
      `
      await execAsync(`powershell -NoProfile -Command "${ps.replace(/\n/g, ' ')}"`)
    } else {
      await execAsync(`kill -CONT ${pid}`)
    }
    return { success: true, message: `MT5 resumed (PID ${pid}).` }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { success: false, message: `Could not resume MT5: ${msg}` }
  }
}
