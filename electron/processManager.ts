/**
 * MT5 process control.
 *
 * Lock strategy (Layer 1 + Layer 2):
 *   Layer 1 — Kill MT5 completely. Trade stays live because SL/TP are
 *             server-side; the broker's server holds the position.
 *   Layer 2 — Relaunch blocker: poll every second, kill MT5 the instant
 *             it reappears regardless of how it was started.
 */

import { exec, execFile, spawn } from 'child_process'
import { promisify } from 'util'
import { getSettings } from './db'

const execAsync = promisify(exec)

// ── Helpers ───────────────────────────────────────────────────────────────────

function processBaseName(mt5ProcessName: string): string {
  return mt5ProcessName.replace(/^.*[\\/]/, '') // strip path, keep filename
}

export async function getMt5Pid(): Promise<number | null> {
  const name = processBaseName(getSettings().mt5ProcessName)
  try {
    if (process.platform === 'win32') {
      const { stdout } = await execAsync(
        `tasklist /FI "IMAGENAME eq ${name}" /FO CSV /NH`,
        { timeout: 3000 }
      )
      const match = stdout.match(/"[^"]+","(\d+)"/)
      return match ? parseInt(match[1], 10) : null
    } else {
      const { stdout } = await execAsync(`pgrep -x "${name}"`, { timeout: 3000 })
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

// ── Layer 1: Kill ─────────────────────────────────────────────────────────────

export async function killMt5(): Promise<{ success: boolean; message: string }> {
  const name = processBaseName(getSettings().mt5ProcessName)
  try {
    if (process.platform === 'win32') {
      await execAsync(`taskkill /F /IM "${name}"`, { timeout: 5000 })
    } else {
      await execAsync(`pkill -9 -x "${name.replace(/\.exe$/i, '')}"`, { timeout: 5000 })
    }
    return { success: true, message: `MT5 (${name}) terminated.` }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    // Not running = fine
    if (msg.includes('not found') || msg.includes('No such process') ||
        msg.includes('ERROR: The process')) {
      return { success: true, message: 'MT5 was not running.' }
    }
    return { success: false, message: msg }
  }
}

// ── Layer 2: Relaunch blocker ─────────────────────────────────────────────────
// Polls every second. The instant MT5 appears, kills it again.
// Covers every relaunch vector: Start menu, Run dialog, file explorer,
// Task Manager, scripts, etc.

let blockerTimer: ReturnType<typeof setInterval> | null = null
let blockerActive = false

export function startMt5Blocker() {
  if (blockerTimer) return
  blockerActive = true

  blockerTimer = setInterval(async () => {
    if (!blockerActive) return
    const name = processBaseName(getSettings().mt5ProcessName)
    try {
      if (process.platform === 'win32') {
        // Silent — don't throw if not found
        exec(`taskkill /F /IM "${name}" >nul 2>&1`)
      } else {
        exec(`pkill -9 -x "${name.replace(/\.exe$/i, '')}" 2>/dev/null`)
      }
    } catch { /* ignore */ }
  }, 1000)
}

export function stopMt5Blocker() {
  blockerActive = false
  if (blockerTimer) {
    clearInterval(blockerTimer)
    blockerTimer = null
  }
}

// ── Get the display MT5's window is on (before killing) ───────────────────────

export async function getMt5DisplayBounds(): Promise<Electron.Rectangle | null> {
  if (process.platform !== 'win32') return null
  const name = processBaseName(getSettings().mt5ProcessName).replace(/\.exe$/i, '')

  try {
    const ps = `
      Add-Type @"
      using System; using System.Runtime.InteropServices;
      public class WinInfo {
        [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
        [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L,T,R,B; }
      }
"@
      $proc = Get-Process -Name "${name}" -ErrorAction SilentlyContinue | Select-Object -First 1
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

// ── Launch MT5 on unlock ──────────────────────────────────────────────────────

export async function launchMt5(): Promise<{ success: boolean; message: string }> {
  const { mt5ProcessName } = getSettings()

  const candidates: string[] = mt5ProcessName.includes('/') || mt5ProcessName.includes('\\')
    ? [mt5ProcessName]
    : [
        'C:\\Program Files\\MetaTrader 5\\terminal64.exe',
        'C:\\Program Files (x86)\\MetaTrader 5\\terminal64.exe',
        `${process.env.APPDATA}\\MetaTrader 5\\terminal64.exe`,
      ]

  for (const p of candidates) {
    try {
      spawn(p, [], { detached: true, stdio: 'ignore' }).unref()
      return { success: true, message: 'MT5 launched.' }
    } catch { /* try next */ }
  }

  return {
    success: false,
    message: 'Could not find MT5. Set the full path in Settings → MT5 process name.',
  }
}
