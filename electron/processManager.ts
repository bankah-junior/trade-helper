/**
 * MT5 process control.
 *
 * Lock strategy (Layer 1 + Layer 2):
 *   Layer 1 — Kill MT5 completely. Trade stays live because SL/TP are
 *             server-side; the broker's server holds the position.
 *   Layer 2 — Relaunch blocker: poll every second, kill MT5 the instant
 *             it reappears regardless of how it was started.
 *
 * Key design: we capture the full executable path BEFORE killing so we
 * can relaunch the exact same binary on unlock — works for any broker
 * (Darwinex, XM, IC Markets, etc.) without hardcoded paths.
 */

import { exec, spawn } from 'child_process'
import { promisify } from 'util'
import { getSettings } from './db'

const execAsync = promisify(exec)

// Stored when we kill MT5 — used to relaunch the right binary on unlock
let storedMt5Path: string | null = null

// ── Helpers ───────────────────────────────────────────────────────────────────

function processBaseName(mt5ProcessName: string): string {
  return mt5ProcessName.replace(/^.*[\\/]/, '')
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

// ── Get the full executable path of the running MT5 process ──────────────────

async function getMt5ExePath(): Promise<string | null> {
  if (process.platform !== 'win32') return null
  const name = processBaseName(getSettings().mt5ProcessName).replace(/\.exe$/i, '')
  try {
    const { stdout } = await execAsync(
      `powershell -NoProfile -WindowStyle Hidden -Command "(Get-Process -Name '${name}' -ErrorAction SilentlyContinue | Select-Object -First 1).Path"`,
      { timeout: 3000 }
    )
    const p = stdout.trim()
    return p.length > 0 ? p : null
  } catch {
    return null
  }
}

// ── Layer 1: Kill ─────────────────────────────────────────────────────────────

export async function killMt5(): Promise<{ success: boolean; message: string }> {
  const name = processBaseName(getSettings().mt5ProcessName)

  // Capture path BEFORE killing so we can relaunch later
  const exePath = await getMt5ExePath()
  if (exePath) storedMt5Path = exePath

  try {
    if (process.platform === 'win32') {
      await execAsync(`taskkill /F /IM "${name}"`, { timeout: 5000 })
    } else {
      await execAsync(`pkill -9 -x "${name.replace(/\.exe$/i, '')}"`, { timeout: 5000 })
    }
    return { success: true, message: `MT5 (${name}) terminated.` }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (msg.includes('not found') || msg.includes('No such process') ||
        msg.includes('ERROR: The process')) {
      return { success: true, message: 'MT5 was not running.' }
    }
    return { success: false, message: msg }
  }
}

// ── Layer 2: Relaunch blocker ─────────────────────────────────────────────────

let blockerTimer: ReturnType<typeof setInterval> | null = null
let blockerActive = false

export function startMt5Blocker() {
  if (blockerTimer) return
  blockerActive = true

  const name = processBaseName(getSettings().mt5ProcessName)

  blockerTimer = setInterval(() => {
    if (!blockerActive) return
    if (process.platform === 'win32') {
      exec(`taskkill /F /IM "${name}" >nul 2>&1`)
    } else {
      exec(`pkill -9 -x "${name.replace(/\.exe$/i, '')}" 2>/dev/null`)
    }
  }, 1000)
}

export function stopMt5Blocker() {
  blockerActive = false
  if (blockerTimer) { clearInterval(blockerTimer); blockerTimer = null }
}

// ── Get the display MT5's window is on ───────────────────────────────────────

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

// ── Relaunch MT5 on unlock ────────────────────────────────────────────────────

export async function launchMt5(): Promise<{ success: boolean; message: string }> {
  const { mt5ProcessName } = getSettings()

  // Priority order:
  // 1. Path captured when we killed MT5 (most reliable — exact binary)
  // 2. mt5ProcessName if it's a full path (user configured)
  // 3. Common broker install paths as fallback

  const isFullPath = mt5ProcessName.includes('\\') || mt5ProcessName.includes('/')

  const candidates = [
    storedMt5Path,
    isFullPath ? mt5ProcessName : null,
    'C:\\Program Files\\MetaTrader 5\\terminal64.exe',
    'C:\\Program Files (x86)\\MetaTrader 5\\terminal64.exe',
  ].filter(Boolean) as string[]

  // Also scan common broker-named install dirs dynamically
  const programFiles = process.env['ProgramFiles'] ?? 'C:\\Program Files'
  const programFilesX86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'

  for (const dir of [programFiles, programFilesX86]) {
    try {
      const { stdout } = await execAsync(
        `powershell -NoProfile -WindowStyle Hidden -Command "Get-ChildItem '${dir}' -Filter terminal64.exe -Recurse -Depth 2 -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName"`,
        { timeout: 5000 }
      )
      const found = stdout.trim()
      if (found) candidates.push(found)
    } catch { /* skip */ }
  }

  for (const p of candidates) {
    try {
      spawn(p, [], { detached: true, stdio: 'ignore' }).unref()
      storedMt5Path = p  // remember for next time
      return { success: true, message: `MT5 launched from ${p}` }
    } catch { /* try next */ }
  }

  return {
    success: false,
    message: 'Could not find MT5. Set the full path in Settings → MT5 process name, e.g. C:\\Program Files\\Darwinex MetaTrader 5\\terminal64.exe',
  }
}
