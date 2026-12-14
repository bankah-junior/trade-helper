import { exec, execFile, spawn } from 'child_process'
import { promisify } from 'util'
import { getSettings } from './db'

const execAsync = promisify(exec)

/**
 * Returns true if the MT5 process is currently running.
 */
export async function isMt5Running(): Promise<boolean> {
  const { mt5ProcessName } = getSettings()
  try {
    if (process.platform === 'win32') {
      const { stdout } = await execAsync(
        `tasklist /FI "IMAGENAME eq ${mt5ProcessName}" /NH`
      )
      return stdout.toLowerCase().includes(mt5ProcessName.toLowerCase())
    } else if (process.platform === 'darwin') {
      const { stdout } = await execAsync(`pgrep -x "${mt5ProcessName}"`)
      return stdout.trim().length > 0
    } else {
      // Linux
      const { stdout } = await execAsync(`pgrep -x "${mt5ProcessName}"`)
      return stdout.trim().length > 0
    }
  } catch {
    return false
  }
}

/**
 * Kills the MT5 process.
 */
export async function killMt5(): Promise<{ success: boolean; message: string }> {
  const { mt5ProcessName } = getSettings()
  try {
    if (process.platform === 'win32') {
      await execAsync(`taskkill /F /IM "${mt5ProcessName}"`)
    } else {
      await execAsync(`pkill -x "${mt5ProcessName}"`)
    }
    return { success: true, message: `${mt5ProcessName} terminated.` }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    // If the process wasn't running, that's fine
    if (msg.includes('not found') || msg.includes('No such process') || msg.includes('ERROR: The process')) {
      return { success: true, message: 'MT5 was not running.' }
    }
    return { success: false, message: msg }
  }
}

/**
 * Attempts to re-launch MT5.
 * On Windows we look for the executable in common install paths.
 * Users can override via settings (mt5ProcessName can be a full path).
 */
export async function launchMt5(): Promise<{ success: boolean; message: string }> {
  const { mt5ProcessName } = getSettings()

  const commonPaths: Record<string, string[]> = {
    win32: [
      'C:\\Program Files\\MetaTrader 5\\terminal64.exe',
      'C:\\Program Files (x86)\\MetaTrader 5\\terminal64.exe',
    ],
    darwin: [
      '/Applications/MetaTrader 5.app/Contents/MacOS/terminal',
    ],
    linux: [
      '/opt/metatrader5/terminal',
      `${process.env.HOME}/.wine/drive_c/Program Files/MetaTrader 5/terminal64.exe`,
    ],
  }

  // If the user provided a full path in settings, use it directly
  const candidates =
    mt5ProcessName.includes('/') || mt5ProcessName.includes('\\')
      ? [mt5ProcessName]
      : commonPaths[process.platform] ?? []

  for (const p of candidates) {
    try {
      if (process.platform === 'win32') {
        spawn(p, [], { detached: true, stdio: 'ignore' }).unref()
      } else {
        spawn(p, [], { detached: true, stdio: 'ignore' }).unref()
      }
      return { success: true, message: 'MT5 launched.' }
    } catch {
      // try next path
    }
  }

  return {
    success: false,
    message:
      'Could not find MT5. Please set the full path in Settings → MT5 executable path.',
  }
}
