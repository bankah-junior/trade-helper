import { app, BrowserWindow, Tray, Menu, nativeImage, screen } from 'electron'
import path from 'path'
import { setupIpcHandlers } from './ipc'
import { getMt5DisplayBounds } from './processManager'

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged

let mainWindow:    BrowserWindow | null = null
let overlayWindow: BrowserWindow | null = null
let timerWindow:   BrowserWindow | null = null
let tray:          Tray | null = null
let isQuitting     = false

// The display ID the overlay is currently covering
let overlayDisplayId: number | null = null

// MT5 display-follow watcher
let mt5WatchTimer: ReturnType<typeof setInterval> | null = null

export function getMainWindow()    { return mainWindow }
export function getTimerWindow()   { return timerWindow }
export function getOverlayWindow() { return overlayWindow }

export function broadcastToOverlays(channel: string, ...args: unknown[]) {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send(channel, ...args)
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
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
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

// ── Overlay — covers only the display MT5 is on ───────────────────────────────

function buildOverlayUrl(): string {
  // The ?w=overlay param lets us set data-window BEFORE React mounts,
  // eliminating the flash of unstyled content on secondary displays
  return isDev
    ? 'http://localhost:5173/#/overlay?w=overlay'
    : `file://${path.join(__dirname, '../dist/index.html')}#/overlay?w=overlay`
}

function getDisplayForPoint(x: number, y: number): Electron.Display {
  return screen.getDisplayNearestPoint({ x, y })
}

function spawnOverlayOnDisplay(display: Electron.Display) {
  // Destroy any existing overlay first
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.removeAllListeners('close')
    overlayWindow.close()
    overlayWindow = null
  }

  overlayDisplayId = display.id

  overlayWindow = new BrowserWindow({
    x:      display.bounds.x,
    y:      display.bounds.y,
    width:  display.bounds.width,
    height: display.bounds.height,
    fullscreen: process.platform !== 'linux',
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

  if (process.platform === 'linux') overlayWindow.setBounds(display.bounds)

  overlayWindow.setAlwaysOnTop(true, 'screen-saver')
  overlayWindow.loadURL(buildOverlayUrl())
  overlayWindow.on('close', (e) => e.preventDefault())
  overlayWindow.on('closed', () => { overlayWindow = null; overlayDisplayId = null })
}

export async function createOverlayWindow() {
  // Try to detect which display MT5 is on
  const mt5Bounds = await getMt5DisplayBounds()

  let targetDisplay: Electron.Display

  if (mt5Bounds) {
    // MT5 window found — cover the display it's on
    targetDisplay = getDisplayForPoint(mt5Bounds.x, mt5Bounds.y)
  } else {
    // MT5 not found or non-Windows — fall back to primary display
    targetDisplay = screen.getPrimaryDisplay()
  }

  spawnOverlayOnDisplay(targetDisplay)

  // Start watching in case MT5 is dragged to another screen
  startMt5DisplayWatch()
}

export function destroyOverlayWindow() {
  stopMt5DisplayWatch()

  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.removeAllListeners('close')
    overlayWindow.close()
    overlayWindow = null
  }
  overlayDisplayId = null
}

// ── MT5 display watcher ───────────────────────────────────────────────────────
// Checks every second if MT5 moved to a different display.
// If it did, the overlay follows it — covering the new display, freeing the old one.

export function startMt5DisplayWatch() {
  if (mt5WatchTimer) return
  mt5WatchTimer = setInterval(async () => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return

    const mt5Bounds = await getMt5DisplayBounds()
    if (!mt5Bounds) return

    const currentDisplay = getDisplayForPoint(mt5Bounds.x, mt5Bounds.y)

    // If MT5 is now on a different display, move the overlay there
    if (currentDisplay.id !== overlayDisplayId) {
      spawnOverlayOnDisplay(currentDisplay)
    }
  }, 1000)
}

export function stopMt5DisplayWatch() {
  if (mt5WatchTimer) { clearInterval(mt5WatchTimer); mt5WatchTimer = null }
}

// ── Timer window (management countdown widget) ────────────────────────────────

export function createTimerWindow(symbol: string, action: string) {
  if (timerWindow) { timerWindow.focus(); return }

  const { width, height } = screen.getPrimaryDisplay().workAreaSize
  const W = 220, H = 130

  timerWindow = new BrowserWindow({
    width: W, height: H,
    x: width - W - 16,
    y: height - H - 16,
    alwaysOnTop: true,
    frame: false,
    resizable: false,
    movable: false,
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
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
})

app.on('window-all-closed', () => { /* stay alive in tray */ })
