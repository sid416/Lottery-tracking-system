// Desktop shell: one window, local files only, no Node in the renderer.
// Data lives in the OS user-data folder (outside the install folder, so
// updates and uninstalls never touch it) via storage.cjs, which is where
// the tested logic is. This file is wiring: window, dialogs, IPC. The
// renderer never supplies a file path -- dialogs here choose every path.
'use strict'
const { app, BrowserWindow, dialog, ipcMain, session } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { MAX_IMPORT_BYTES, createStore, describeImport, inspectImport, writeFileAtomic } =
  require('./storage.cjs')

const INDEX = path.join(__dirname, '..', 'dist', 'index.html')
let win = null
let store = null

// One process owns the data file. A second launch focuses the first
// instead of opening a second writer that would overwrite it.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => { if (win) { win.restore(); win.focus() } })
  app.whenReady().then(start)
}

function start() {
  store = createStore(app.getPath('userData'))
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, cb) => cb(false))
  registerIpc()
  win = new BrowserWindow({
    width: 1200,
    height: 850,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  // Local page only: no navigation away from it (a reload of the same file
  // is allowed, import/restore depend on it), no new windows, ever.
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== pathToFileURL(INDEX).href) event.preventDefault()
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.on('closed', () => { win = null })
  win.loadFile(INDEX)
  app.on('window-all-closed', () => app.quit())
}

function fromOurWindow(event) {
  if (!win || event.sender !== win.webContents) throw new Error('Unknown sender.')
}

function registerIpc() {
  ipcMain.on('storeops:storage', (event, op, key, value) => {
    try {
      fromOurWindow(event)
      const ops = {
        get: () => store.getItem(key),
        set: () => store.setItem(key, value),
        remove: () => store.removeItem(key),
        error: () => store.storageError(),
      }
      if (!Object.hasOwn(ops, op)) throw new Error(`Unknown storage operation: ${String(op)}`)
      event.returnValue = { ok: true, value: ops[op]() ?? null }
    } catch (e) {
      event.returnValue = { ok: false, error: e.message }
    }
  })

  ipcMain.handle('storeops:export', async (event) => {
    fromOurWindow(event)
    if (store.storageError()) return { ok: false, message: store.storageError() }
    const today = new Date()
    const pad = (n) => String(n).padStart(2, '0')
    const name = `storeops-backup-${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}.json`
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Export storeops data', defaultPath: name,
      filters: [{ name: 'storeops data', extensions: ['json'] }],
    })
    if (canceled || !filePath) return { ok: false, cancelled: true, message: 'Export cancelled.' }
    try {
      // Atomic: re-exporting over yesterday's backup can never leave a
      // half-written file wearing its name.
      writeFileAtomic(filePath, store.exportText())
    } catch (e) {
      return { ok: false, message: `Export failed: ${e.message}` }
    }
    return { ok: true, message: `Exported to ${filePath}.` }
  })

  ipcMain.handle('storeops:import', async (event) => {
    fromOurWindow(event)
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Import storeops data', properties: ['openFile'],
      filters: [{ name: 'storeops data', extensions: ['json'] }],
    })
    if (canceled || !filePaths[0]) return { ok: false, cancelled: true, message: 'Import cancelled.' }
    let text, inspected
    try {
      const stat = fs.statSync(filePaths[0]) // size refused before any read
      if (!stat.isFile() || stat.size > MAX_IMPORT_BYTES)
        return { ok: false, message: 'That file is too large to be a storeops export. Nothing was changed.' }
      text = fs.readFileSync(filePaths[0], 'utf8')
      // Shape, non-empty games, counts: rejected before the user is asked.
      inspected = inspectImport(text)
    } catch (e) {
      return { ok: false, message: `${e.message} Nothing was changed.` }
    }
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      buttons: ['Cancel', 'Import and replace'],
      defaultId: 0, cancelId: 0,
      message: 'Replace all current storeops data with this file?',
      detail: describeImport(path.basename(filePaths[0]), inspected) + '\n\n' +
        'The current data file is kept in the backups folder first, ' +
        'but the app will show only the imported data.',
    })
    if (response !== 1) return { ok: false, cancelled: true, message: 'Import cancelled.' }
    try {
      store.importText(text)
    } catch (e) {
      return { ok: false, message: `Import failed: ${e.message}` }
    }
    return { ok: true, message: 'Data imported.' }
  })

  ipcMain.handle('storeops:restore', (event) => {
    fromOurWindow(event)
    try {
      return { ok: true, message: `Restored ${store.restoreLatestBackup()}.` }
    } catch (e) {
      return { ok: false, message: e.message }
    }
  })
}
