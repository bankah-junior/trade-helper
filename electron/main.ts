import { app, BrowserWindow, Tray, Menu, nativeImage } from 'electron'
import path from 'path'
import { setupIpcHandlers } from './ipc'

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged

let mainWindow: BrowserWindow | null = null
let overlayWindow: BrowserWindow | null = null
let tray: Tray | null = null

export function getOverlayWindow() { return overlayWindow }
export function getMainWindow()    { return mainWindow }

// ── Tray ──────────────────────────────────────────────────────────────────────

function createTray() {
  // Use a blank 16x16 image if no icon asset exists yet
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

  const menu = Menu.buildFromTemplate([
    { label: 'Open Trade Helper', click: showMainWindow },
    { type: 'separator' },
    { label: 'Quit', click: () => { app.quit() } },
  ])
  tray.setContextMenu(menu)

  // Single click on tray icon shows the window
  tray.on('click', showMainWindow)
}

function showMainWindow() {
  if (!mainWindow) {
    createMainWindow()
    return
  }
  mainWindow.show()
  mainWindow.focus()
}

// ── Main window ───────────────────────────────────────────────────────────────

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 750,
    minWidth: 800,
    minHeight: 600,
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

  mainWindow.once('ready-to-show', () => { mainWindow!.show() })

  // Hide to tray instead of quitting on close
  mainWindow.on('close', (e) => {
    if (!app.isQuitting) {
      e.preventDefault()
      mainWindow!.hide()
    }
  })

  mainWindow.on('closed', () => { mainWindow = null })
}

// ── Overlay window ────────────────────────────────────────────────────────────

export function createOverlayWindow() {
  if (overlayWindow) { overlayWindow.focus(); return }

  overlayWindow = new BrowserWindow({
    fullscreen: true,
    alwaysOnTop: true,
    frame: false,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    backgroundColor: '#080d1a',
  })

  const overlayUrl = isDev
    ? 'http://localhost:5173/#/overlay'
    : `file://${path.join(__dirname, '../dist/index.html')}#/overlay`

  overlayWindow.loadURL(overlayUrl)
  overlayWindow.on('close', (e) => { e.preventDefault() })
  overlayWindow.on('closed', () => { overlayWindow = null })
}

export function destroyOverlayWindow() {
  if (overlayWindow) {
    overlayWindow.removeAllListeners('close')
    overlayWindow.close()
    overlayWindow = null
  }
}

// ── App lifecycle ─────────────────────────────────────────────────────────────

// Prevent the app from quitting when last window closes — it lives in the tray
app.on('before-quit', () => { (app as typeof app & { isQuitting: boolean }).isQuitting = true })

app.whenReady().then(() => {
  // Keep running in background — don't quit when dock/taskbar icon is clicked away
  app.setActivationPolicy?.('accessory') // macOS: no dock icon while hidden

  setupIpcHandlers()
  createMainWindow()
  createTray()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
})

app.on('window-all-closed', () => {
  // Do NOT quit — the tray keeps the app alive
})
