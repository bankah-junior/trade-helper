import { app, BrowserWindow, Tray, Menu, nativeImage, screen } from 'electron'
import path from 'path'
import { setupIpcHandlers } from './ipc'

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged

let mainWindow:    BrowserWindow | null = null
let overlayWindow: BrowserWindow | null = null
let timerWindow:   BrowserWindow | null = null
let tray:          Tray | null = null
let isQuitting = false

export function getOverlayWindow() { return overlayWindow }
export function getMainWindow()    { return mainWindow }
export function getTimerWindow()   { return timerWindow }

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

// ── Overlay (fullscreen lock screen) ─────────────────────────────────────────

export function createOverlayWindow() {
  if (overlayWindow) { overlayWindow.focus(); return }

  overlayWindow = new BrowserWindow({
    fullscreen: true, alwaysOnTop: true, frame: false,
    skipTaskbar: true, resizable: false, movable: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
    backgroundColor: '#080d1a',
  })

  const url = isDev
    ? 'http://localhost:5173/#/overlay'
    : `file://${path.join(__dirname, '../dist/index.html')}#/overlay`

  overlayWindow.loadURL(url)
  overlayWindow.on('close', (e) => e.preventDefault())
  overlayWindow.on('closed', () => { overlayWindow = null })
}

export function destroyOverlayWindow() {
  if (overlayWindow) {
    overlayWindow.removeAllListeners('close')
    overlayWindow.close()
    overlayWindow = null
  }
}

// ── Timer window (management countdown — small floating widget) ───────────────

export function createTimerWindow(symbol: string, action: string) {
  if (timerWindow) { timerWindow.focus(); return }

  // Pin to bottom-right corner of primary display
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
    focusable: false,         // doesn't steal focus from MT5
    transparent: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
  })

  const url = isDev
    ? `http://localhost:5173/#/timer?symbol=${encodeURIComponent(symbol)}&action=${encodeURIComponent(action)}`
    : `file://${path.join(__dirname, '../dist/index.html')}#/timer?symbol=${encodeURIComponent(symbol)}&action=${encodeURIComponent(action)}`

  timerWindow.loadURL(url)
  timerWindow.on('close', (e) => e.preventDefault())   // only destroyed programmatically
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

app.on('window-all-closed', () => {
  // Stay alive in tray
})
