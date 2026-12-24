import { app, BrowserWindow, dialog, Tray, Menu, nativeImage, screen, shell } from 'electron'
import path from 'path'
import { pathToFileURL } from 'url'
import { setupIpcHandlers } from './ipc'
import { getLockState } from './lockManager'
import { AUTHOR_URL, IPC } from './types'
import type { Mt5Position, UnlockReason } from './types'

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged
const isE2ETest = !app.isPackaged && process.env.TRADE_HELPER_E2E === '1'
const useDevServer = isDev && !isE2ETest   // tests load the built app instead
// Electron rounds frameless windows on Linux by default, which would leave gaps around the lock overlay
const roundedCorners = process.platform !== 'linux'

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
let detectedPosition: Mt5Position | null = null   // what detectionWindow is showing
let tray:          Tray | null = null
let isQuitting     = false

// The display MT5 was on when the current lock started
let overlayDisplayId: number | null = null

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
    if (url === AUTHOR_URL) void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (useDevServer) {
    mainWindow.loadURL('http://localhost:5173')
    mainWindow.webContents.openDevTools()
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }

  mainWindow.once('ready-to-show', () => mainWindow!.show())
  mainWindow.on('close', (e) => { if (!isQuitting) { e.preventDefault(); mainWindow!.hide() } })
  mainWindow.on('closed', () => { mainWindow = null })
}

// ── Fullscreen overlay ────────────────────────────────────────────────────────

function buildUrl(hash: string): string {
  return useDevServer
    ? `http://localhost:5173/${hash}`
    : `${pathToFileURL(path.join(__dirname, '../dist/index.html')).href}${hash}`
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
    alwaysOnTop: true, frame: false, roundedCorners,
    // A fixed-size fullscreen window ends up larger than the display (electron/electron#56010)
    skipTaskbar: true, resizable: process.platform !== 'linux', movable: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
    backgroundColor: '#080d1a',
  })
  if (process.platform === 'linux') overlayWindow.setBounds(display.bounds)
  const window = overlayWindow
  window.on('leave-full-screen', () => { if (!window.isDestroyed()) window.setResizable(false) })
  overlayWindow.setAlwaysOnTop(true, 'screen-saver')
  overlayWindow.loadURL(buildUrl('#/overlay?w=overlay'))
  overlayWindow.on('close', (e) => e.preventDefault())
  overlayWindow.on('closed', () => { overlayWindow = null })
}

/** Covers the display at the given point, or the one covered last if there is none. */
export function createOverlayWindow(mt5Position?: { x: number; y: number } | null) {
  const target = mt5Position
    ? getDisplayForPoint(mt5Position.x, mt5Position.y)
    : screen.getAllDisplays().find(display => display.id === overlayDisplayId) ?? screen.getPrimaryDisplay()
  spawnOverlayOnDisplay(target)
}

export function destroyOverlayWindow() {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.removeAllListeners('close')
    overlayWindow.close()
    overlayWindow = null
  }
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
    frame: false, roundedCorners,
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

/** Refreshes the popup if it is already showing this position. */
export function updateDetectionWindow(position: Mt5Position): boolean {
  if (!detectionWindow || detectionWindow.isDestroyed() ||
      detectedPosition?.ticket !== position.ticket ||
      detectedPosition.mt5InstancePath !== position.mt5InstancePath) return false
  detectedPosition = position
  detectionWindow.webContents.send(IPC.NEW_POSITION_DETECTED, position)
  return true
}

export function createDetectionWindow(position: Mt5Position, updated: boolean) {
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
    frame: false, roundedCorners,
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
  detectedPosition = position
  window.setAlwaysOnTop(true, 'floating')
  const encodedPosition = encodeURIComponent(JSON.stringify(position))
  window.loadURL(buildUrl(`#/detection?w=detection&updated=${updated ? 1 : 0}&position=${encodedPosition}`))
  window.on('closed', () => {
    if (detectionWindow === window) detectionWindow = null
  })
}

export function closeDetectionWindow() {
  if (detectionWindow && !detectionWindow.isDestroyed()) detectionWindow.close()
}

// ── Journal prompt ────────────────────────────────────────────────────────────

export function createJournalWindow(tradeId: string, reason: UnlockReason | null, profit: number | null) {
  const { x, y, width } = screen.getPrimaryDisplay().workArea
  const W = 380, H = 560
  const window = new BrowserWindow({
    width: W, height: H,
    x: x + width - W - 20, y: y + 20,
    alwaysOnTop: true,
    minimizable: false, maximizable: false,
    autoHideMenuBar: true,
    title: 'Trade Helper — Journal',
    backgroundColor: '#0f172a',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
  })
  const query = new URLSearchParams({ w: 'journal', tradeId })
  if (reason) query.set('reason', reason)
  if (profit !== null) query.set('profit', String(profit))
  window.loadURL(buildUrl(`#/journal-prompt?${query}`))
}

// ── Timer window ──────────────────────────────────────────────────────────────

export function createTimerWindow(symbol: string, action: string) {
  if (timerWindow) { timerWindow.focus(); return }

  const { width, height } = screen.getPrimaryDisplay().workAreaSize
  const W = 190, H = 190

  timerWindow = new BrowserWindow({
    width: W, height: H,
    x: width - W - 16, y: height - H - 16,
    alwaysOnTop: true, frame: false, roundedCorners,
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

app.on('before-quit', (event) => {
  if (getLockState().isLocked) {
    event.preventDefault()
    void dialog.showMessageBox({
      type: 'info',
      title: 'Trade Helper',
      message: 'Trade Helper can\'t quit while a trade is locked.',
      detail: 'Close the trade from the lock window first.',
    })
    return
  }
  isQuitting = true
})

// A second copy would run its own blocker and overwrite this one's data
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', showMainWindow)
  app.whenReady().then(() => {
    app.setActivationPolicy?.('accessory')
    setupIpcHandlers()
    createMainWindow()
    createTray()
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createMainWindow() })
  })
}

app.on('window-all-closed', () => { /* stay alive in tray */ })
