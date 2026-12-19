// The only bridge between the renderer and the data file. Synchronous on
// purpose (PLAN story 8): fresh reads must be fresh, and a write must be
// durable or have thrown before the UI says "saved". Main returns errors
// as data; re-throwing here makes them behave exactly like localStorage
// errors in the repositories' existing catches.
'use strict'
const { contextBridge, ipcRenderer } = require('electron')

function sync(op, key, value) {
  const r = ipcRenderer.sendSync('storeops:storage', op, key, value)
  if (!r || !r.ok) throw new Error(r?.error ?? 'The desktop data file did not answer.')
  return r.value
}

contextBridge.exposeInMainWorld('storeopsDesktop', {
  getItem: (key) => sync('get', key),
  setItem: (key, value) => { sync('set', key, value) },
  removeItem: (key) => { sync('remove', key) },
  storageError: () => sync('error'),
  exportData: () => ipcRenderer.invoke('storeops:export'),
  importData: () => ipcRenderer.invoke('storeops:import'),
  restoreBackup: () => ipcRenderer.invoke('storeops:restore'),
})
