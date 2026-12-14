import { app, BrowserWindow, Tray, Menu, nativeImage, screen } from 'electron'
import path from 'path'
import { setupIpcHandlers } from './ipc'

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged

let mainWindow:    BrowserWindow | null = null
let timerWindow:   BrowserWindow | null = null
let tray:          Tray | null = null
let isQuitting     = false

// One overlay per display — keyed by display.id
const overlayWindows = new Map<number, BrowserWindow>()

export function getMainWindow()  { return mainWindow }
export function getTimerWindow() { return timerWindow }

// Returns the first overlay (for IPC that only needs one target)
export function getOverlayWindow(): BrowserWindow | null {
  return overlayWindows.values().next().value ?? null
}

// Broadcast to all overlays
export function broadcastToOverlays(channel: string, ...args: unknown[]) {
  for (const win of overlayWindows.values()) {
    if (!win.isDestroyed()) win.webContents.send(channel, ...args)
  }
}

// ── Tray ──────────────────────────────────────────────────────────────────────

function createTray() {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'assets', 'icon.png')
    : path.join(__dirname, '../build/icon.png')

  let icon: Electron.NativeImage
  try {
    icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
  } catch {
    icon = nativeImage.createEmpty()
  }

  tray = new Tray(icon)
  tray.setToolTip('Trade Helper — monitoring MT5')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Trade Helper', click: showMainWindow },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]))
  tray.on('click', showMainWindow)
}

function showMainWindow() {
  if (!mainWindow) { createMainWindow(); return }
  mainWindow.show()
  mainWindow.focus()
}

// ── Main window ───────────────────────────────────────────────────────────────

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1100, height: 750, minWidth: 800, minHeight: 600,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#0f172a',
    show: false,
  })

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173')
    mainWindow.webContents.openDevTools()
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }

  mainWindow.once('ready-to-show', () => mainWindow!.show())
  mainWindow.on('close', (e) => { if (!isQuitting) { e.preventDefault(); mainWindow!.hide() } })
  mainWindow.on('closed', () => { mainWindow = null })
}

// ── Overlay — one per display ─────────────────────────────────────────────────

function buildOverlayUrl(): string {
  return isDev
    ? 'http://localhost:5173/#/overlay'
    : `file://${path.join(__dirname, '../dist/index.html')}#/overlay`
}

function createOverlayForDisplay(display: Electron.Display): BrowserWindow {
  const win = new BrowserWindow({
    // Position and size exactly on this display
    x:      display.bounds.x,
    y:      display.bounds.y,
    width:  display.bounds.width,
    height: display.bounds.height,
    fullscreen: process.platform !== 'linux', // Linux handles this differently
    alwaysOnTop: true,
    frame: false,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    backgroundColor: '#080d1a',
  })

  win.loadURL(buildOverlayUrl())

  // On non-fullscreen platforms, manually maximise to the display bounds
  if (process.platform === 'linux') {
    win.setBounds(display.bounds)
  }

  // Always on top — use the highest level available
  win.setAlwaysOnTop(true, 'screen-saver')

  win.on('close', (e) => e.preventDefault())
  win.on('closed', () => { overlayWindows.delete(display.id) })

  overlayWindows.set(display.id, win)
  return win
}

export function createOverlayWindow() {
  const displays = screen.getAllDisplays()
  for (const display of displays) {
    if (!overlayWindows.has(display.id)) {
      createOverlayForDisplay(display)
    }
  }

  // Watch for new displays being connected while locked
  screen.on('display-added', onDisplayAdded)
}

export function destroyOverlayWindow() {
  screen.off('display-added', onDisplayAdded)

  for (const [id, win] of overlayWindows) {
    if (!win.isDestroyed()) {
      win.removeAllListeners('close')
      win.close()
    }
    overlayWindows.delete(id)
  }
}

function onDisplayAdded(_event: Electron.Event, display: Electron.Display) {
  // A new monitor was plugged in while locked — cover it immediately
  createOverlayForDisplay(display)
}

// ── MT5 window watcher ────────────────────────────────────────────────────────
// Polls every second to check if the MT5 window has escaped to another display.
// If it has, we move it back to the primary display behind the overlay.
// This handles the case where the OS allows moving a suspended window's title bar.

let mt5WatchTimer: ReturnType<typeof setInterval> | null = null

export function startMt5DisplayWatch(mt5ProcessName: string) {
  if (mt5WatchTimer) return
  mt5WatchTimer = setInterval(() => enforceMt5Position(mt5ProcessName), 1000)
}

export function stopMt5DisplayWatch() {
  if (mt5WatchTimer) { clearInterval(mt5WatchTimer); mt5WatchTimer = null }
}

async function enforceMt5Position(mt5ProcessName: string) {
  if (process.platform !== 'win32') return
  if (overlayWindows.size === 0) return

  // PowerShell: get the MT5 window position and move it behind overlays
  // We use SetWindowPos to place it at (0,0) on the primary display
  // HWND_BOTTOM = 1 puts it behind everything
  const { exec } = await import('child_process')
  const procName = mt5ProcessName.replace(/\.exe$/i, '')

  const ps = `
    Add-Type @"
    using System;
    using System.Runtime.InteropServices;
    public class WinPos {
      [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
      [DllImport("user32.dll")] public static extern IntPtr FindWindow(string lpClassName, string lpWindowName);
      [DllImport("user32.dll", SetLastError=true)] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
      [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
      [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    }
"@
    $proc = Get-Process -Name "${procName}" -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($proc) {
      $hwnd = $proc.MainWindowHandle
      if ($hwnd -ne [IntPtr]::Zero) {
        $rect = New-Object WinPos+RECT
        [WinPos]::GetWindowRect($hwnd, [ref]$rect) | Out-Null
        $x = $rect.Left; $y = $rect.Top
        # Primary display bounds
        $primary = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
        # If window is outside primary display, move it back
        if ($x -lt $primary.Left -or $x -gt $primary.Right -or $y -lt $primary.Top -or $y -gt $primary.Bottom) {
          # SWP_NOSIZE=1, SWP_NOZORDER=4 — just reposition
          [WinPos]::SetWindowPos($hwnd, [IntPtr]::new(1), 0, 0, 0, 0, 5) | Out-Null
        }
      }
    }
  `

  exec(`powershell -NoProfile -WindowStyle Hidden -Command "${ps.replace(/\n/g, ' ').replace(/"/g, '\\"')}"`)
}

// ── Timer window (management countdown widget) ────────────────────────────────

export function createTimerWindow(symbol: string, action: string) {
  if (timerWindow) { timerWindow.focus(); return }

  // Pin to bottom-right of primary display
  const { width, height } = screen.getPrimaryDisplay().workAreaSize
  const W = 220, H = 130

  timerWindow = new BrowserWindow({
    width: W, height: H,
    x: width - W - 16,
    y: height - H - 16,
    alwaysOnTop: true,
    frame: false, resizable: false, movable: false,
    skipTaskbar: true,
    focusable: false,
    transparent: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  timerWindow.setAlwaysOnTop(true, 'screen-saver')

  const url = isDev
    ? `http://localhost:5173/#/timer?symbol=${encodeURIComponent(symbol)}&action=${encodeURIComponent(action)}`
    : `file://${path.join(__dirname, '../dist/index.html')}#/timer?symbol=${encodeURIComponent(symbol)}&action=${encodeURIComponent(action)}`

  timerWindow.loadURL(url)
  timerWindow.on('close', (e) => e.preventDefault())
  timerWindow.on('closed', () => { timerWindow = null })
}

export function destroyTimerWindow() {
  if (timerWindow) {
    timerWindow.removeAllListeners('close')
    timerWindow.close()
    timerWindow = null
  }
}

// ── App lifecycle ─────────────────────────────────────────────────────────────

app.on('before-quit', () => { isQuitting = true })

app.whenReady().then(() => {
  app.setActivationPolicy?.('accessory')
  setupIpcHandlers()
  createMainWindow()
  createTray()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createMainWindow() })
})

app.on('window-all-closed', () => { /* stay alive in tray */ })
