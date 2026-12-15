import { app, BrowserWindow, Tray, Menu, nativeImage, screen, shell } from 'electron'
import path from 'path'
import { setupIpcHandlers } from './ipc'
import { getMt5DisplayBounds } from './processManager'
import type { Mt5Position } from './types'

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged
const isE2ETest = !app.isPackaged && process.env.TRADE_HELPER_E2E === '1'

if (isE2ETest) {
  const testUserDataPath = process.env.TRADE_HELPER_E2E_USER_DATA
  if (!testUserDataPath || !path.isAbsolute(testUserDataPath)) {
    throw new Error('TRADE_HELPER_E2E_USER_DATA must be an absolute path.')
  }
  app.setPath('userData', testUserDataPath)
}

let mainWindow:    BrowserWindow | null = null
let overlayWindow: BrowserWindow | null = null
let widgetWindow:  BrowserWindow | null = null   // floating lock widget
let timerWindow:   BrowserWindow | null = null   // management countdown
let detectionWindow: BrowserWindow | null = null
let tray:          Tray | null = null
let isQuitting     = false

// The display ID the overlay is currently covering
let overlayDisplayId: number | null = null
// MT5 display-follow watcher
let mt5WatchTimer: ReturnType<typeof setInterval> | null = null

export function getMainWindow()    { return mainWindow }
export function getOverlayWindow() { return overlayWindow }
export function getWidgetWindow()  { return widgetWindow }
export function getTimerWindow()   { return timerWindow }
export function getDetectionWindow() { return detectionWindow }

export function broadcastToOverlays(channel: string, ...args: unknown[]) {
  if (overlayWindow && !overlayWindow.isDestroyed())
    overlayWindow.webContents.send(channel, ...args)
  if (widgetWindow && !widgetWindow.isDestroyed())
    widgetWindow.webContents.send(channel, ...args)
}

// ── Tray ──────────────────────────────────────────────────────────────────────

function createTray() {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'assets', 'icon.png')
    : path.join(__dirname, '../build/icon.png')

  let icon: Electron.NativeImage
  try { icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 }) }
  catch { icon = nativeImage.createEmpty() }

  tray = new Tray(icon)
  tray.setToolTip('Trade Helper — trade with discipline')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Trade Helper', click: showMainWindow },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]))
  tray.on('click', showMainWindow)
}

function showMainWindow() {
  if (!mainWindow) { createMainWindow(); return }
  mainWindow.show(); mainWindow.focus()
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
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url === 'https://x.com/iambankah') void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173')
    if (!isE2ETest) mainWindow.webContents.openDevTools()
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }

  mainWindow.once('ready-to-show', () => mainWindow!.show())
  mainWindow.on('close', (e) => { if (!isQuitting) { e.preventDefault(); mainWindow!.hide() } })
  mainWindow.on('closed', () => { mainWindow = null })
}

// ── Fullscreen overlay ────────────────────────────────────────────────────────

function buildUrl(hash: string): string {
  return isDev
    ? `http://localhost:5173/${hash}`
    : `file://${path.join(__dirname, '../dist/index.html')}${hash}`
}

function getDisplayForPoint(x: number, y: number): Electron.Display {
  return screen.getDisplayNearestPoint({ x, y })
}

function spawnOverlayOnDisplay(display: Electron.Display) {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.removeAllListeners('close')
    overlayWindow.close()
    overlayWindow = null
  }
  overlayDisplayId = display.id

  overlayWindow = new BrowserWindow({
    x: display.bounds.x, y: display.bounds.y,
    width: display.bounds.width, height: display.bounds.height,
    fullscreen: process.platform !== 'linux',
    alwaysOnTop: true, frame: false,
    skipTaskbar: true, resizable: false, movable: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
    backgroundColor: '#080d1a',
  })
  if (process.platform === 'linux') overlayWindow.setBounds(display.bounds)
  overlayWindow.setAlwaysOnTop(true, 'screen-saver')
  overlayWindow.loadURL(buildUrl('#/overlay?w=overlay'))
  overlayWindow.on('close', (e) => e.preventDefault())
  overlayWindow.on('closed', () => { overlayWindow = null; overlayDisplayId = null })
}

export async function createOverlayWindow() {
  const mt5Bounds = await getMt5DisplayBounds()
  const target = mt5Bounds
    ? getDisplayForPoint(mt5Bounds.x, mt5Bounds.y)
    : screen.getPrimaryDisplay()
  spawnOverlayOnDisplay(target)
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

function startMt5DisplayWatch() {
  if (mt5WatchTimer) return
  mt5WatchTimer = setInterval(async () => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return
    const bounds = await getMt5DisplayBounds()
    if (!bounds) return
    const display = getDisplayForPoint(bounds.x, bounds.y)
    if (display.id !== overlayDisplayId) spawnOverlayOnDisplay(display)
  }, 1000)
}

function stopMt5DisplayWatch() {
  if (mt5WatchTimer) { clearInterval(mt5WatchTimer); mt5WatchTimer = null }
}

// ── Lock widget ───────────────────────────────────────────────────────────────
// Small floating always-on-top panel. Default lock mode — less intrusive
// than fullscreen since MT5 is already dead.

export function createWidgetWindow(visible: boolean = true) {
  if (widgetWindow && !widgetWindow.isDestroyed()) {
    widgetWindow.focus(); return
  }

  // Start top-right of primary display
  const { width } = screen.getPrimaryDisplay().workAreaSize
  const W = 280, H = 140

  widgetWindow = new BrowserWindow({
    width: W, height: H,
    x: width - W - 16, y: 16,
    alwaysOnTop: true,
    frame: false,
    resizable: false,
    movable: true,          // draggable so it doesn't block the trader's work
    skipTaskbar: true,
    focusable: true,
    transparent: false,
    show: visible,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
    backgroundColor: '#0a1020',
  })

  widgetWindow.setAlwaysOnTop(true, 'floating')
  widgetWindow.loadURL(buildUrl('#/widget?w=widget'))
  widgetWindow.on('close', (e) => e.preventDefault())
  widgetWindow.on('closed', () => { widgetWindow = null })
}

export function destroyWidgetWindow() {
  if (widgetWindow && !widgetWindow.isDestroyed()) {
    widgetWindow.removeAllListeners('close')
    widgetWindow.close()
    widgetWindow = null
  }
}

export function showWidgetWindow() {
  if (widgetWindow && !widgetWindow.isDestroyed()) widgetWindow.show()
}

export function hideWidgetWindow() {
  if (widgetWindow && !widgetWindow.isDestroyed()) widgetWindow.hide()
}

export function resizeWidgetWindow(height: number) {
  if (!widgetWindow || widgetWindow.isDestroyed() || !Number.isFinite(height)) return false
  const [width, currentHeight] = widgetWindow.getContentSize()
  const nextHeight = Math.max(1, Math.min(420, Math.round(height)))
  if (currentHeight !== nextHeight) widgetWindow.setContentSize(width, nextHeight)
  return true
}

export function createDetectionWindow(position: Mt5Position) {
  if (detectionWindow && !detectionWindow.isDestroyed()) {
    detectionWindow.close()
  }

  const { x, y, width, height } = screen.getPrimaryDisplay().workArea
  const W = 340, H = 250
  detectionWindow = new BrowserWindow({
    width: W,
    height: H,
    x: x + width - W - 20,
    y: y + height - H - 20,
    alwaysOnTop: true,
    frame: false,
    resizable: false,
    movable: true,
    skipTaskbar: true,
    focusable: true,
    transparent: false,
    backgroundColor: '#0f172a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  const window = detectionWindow
  window.setAlwaysOnTop(true, 'floating')
  const encodedPosition = encodeURIComponent(JSON.stringify(position))
  window.loadURL(buildUrl(`#/detection?w=detection&position=${encodedPosition}`))
  window.on('closed', () => {
    if (detectionWindow === window) detectionWindow = null
  })
}

export function closeDetectionWindow() {
  if (detectionWindow && !detectionWindow.isDestroyed()) detectionWindow.close()
}

// ── Timer window ──────────────────────────────────────────────────────────────

export function createTimerWindow(symbol: string, action: string) {
  if (timerWindow) { timerWindow.focus(); return }

  const { width, height } = screen.getPrimaryDisplay().workAreaSize
  const W = 190, H = 190

  timerWindow = new BrowserWindow({
    width: W, height: H,
    x: width - W - 16, y: height - H - 16,
    alwaysOnTop: true, frame: false,
    resizable: false, movable: false,
    skipTaskbar: true, focusable: false, transparent: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
  })
  timerWindow.setAlwaysOnTop(true, 'screen-saver')
  timerWindow.loadURL(buildUrl(`#/timer?w=timer&symbol=${encodeURIComponent(symbol)}&action=${encodeURIComponent(action)}`))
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
