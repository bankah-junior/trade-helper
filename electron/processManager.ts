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

// ── Get the display MT5's window is on ───────────────────────────────────────

export async function getMt5DisplayBounds(): Promise<Electron.Rectangle | null> {
  if (process.platform !== 'win32') return null
  const { mt5ProcessName } = getSettings()
  const procName = mt5ProcessName.replace(/\.exe$/i, '').replace(/^.*[\\/]/, '')

  try {
    const ps = `
      Add-Type @"
      using System; using System.Runtime.InteropServices;
      public class WinInfo {
        [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
        [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L,T,R,B; }
      }
"@
      $proc = Get-Process -Name "${procName}" -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($proc -and $proc.MainWindowHandle -ne 0) {
        $r = New-Object WinInfo+RECT
        [WinInfo]::GetWindowRect($proc.MainWindowHandle, [ref]$r) | Out-Null
        "$($r.L),$($r.T),$($r.R),$($r.B)"
      }
    `
    const { stdout } = await execAsync(
      `powershell -NoProfile -WindowStyle Hidden -Command "${ps.replace(/\n\s*/g, ' ')}"`,
      { timeout: 3000 }
    )
    const parts = stdout.trim().split(',').map(Number)
    if (parts.length !== 4 || parts.some(isNaN)) return null
    const [l, t, r, b] = parts
    return { x: Math.round((l + r) / 2), y: Math.round((t + b) / 2), width: r - l, height: b - t }
  } catch {
    return null
  }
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
