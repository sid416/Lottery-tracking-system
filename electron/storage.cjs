// Desktop data file. Pure Node, no Electron import, so the normal vitest
// run tests it (src/desktopStorage.test.ts). One JSON file in the OS
// user-data folder: { app, version, data: { key: string } }, where the
// strings are exactly what the web repositories put in localStorage -- no
// domain validator is duplicated here, and row-level junk is still caught
// by the app's own loaders, which fail closed.
//
// Every write is atomic (temp file, fsync, rename) and in-memory state is
// committed only after the rename, so a crash or power cut leaves the
// previous good file and memory that agrees with it. Daily backups capture
// the state a day began with. A corrupt file is never overwritten and
// never read as an empty store: operations throw until the user explicitly
// restores a backup or imports.
'use strict'
const path = require('node:path')

const BASE_KEYS = [
  'storeops.games.v1', 'storeops.books.v1', 'storeops.sales.v1', 'storeops.closes.v1',
]
const DRAFT_KEY = 'storeops.sales.v1.draft'
// Exact set, not a pattern the renderer can stretch. Future stories that
// add a storage key must add it here, or desktop saves throw visibly.
const ALLOWED_KEYS = new Set([...BASE_KEYS, DRAFT_KEY].flatMap(
  (k) => [k, k + '.backup', k + '.backup.latest']))
// Generous against years of sales history, bounded against accidents.
const MAX_VALUE_BYTES = 64 * 1024 * 1024
const MAX_IMPORT_BYTES = 128 * 1024 * 1024
const DAILY = /^storeops-\d{4}-\d{2}-\d{2}\.json$/
const KEEP_DAILY = 14

const pad = (n, w = 2) => String(n).padStart(w, '0')
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const stamp = (d) => `${localDate(d)}-${pad(d.getHours())}${pad(d.getMinutes())}` +
  `${pad(d.getSeconds())}-${pad(d.getMilliseconds(), 3)}`

function checkKey(key) {
  if (typeof key !== 'string' || !ALLOWED_KEYS.has(key))
    throw new Error(`Unknown storage key: ${String(key).slice(0, 80)}`)
}
function checkValue(key, value, max) {
  if (typeof value !== 'string') throw new Error(`Value for ${key} must be a string.`)
  if (Buffer.byteLength(value) > max) throw new Error(`Value for ${key} is too large.`)
}

// Atomic replace: temp file beside the target, fsync, rename over it. A
// crash before the rename leaves the previous file (or no file) untouched;
// a leftover temp is ignored and overwritten by the next write.
function writeFileAtomic(target, text, fs = require('node:fs')) {
  const tmp = target + '.tmp'
  const fd = fs.openSync(tmp, 'w')
  try {
    fs.writeSync(fd, text)
    fs.fsyncSync(fd) // on disk before the rename can make it the real file
  } finally { fs.closeSync(fd) }
  fs.renameSync(tmp, target)
}

// Size is checked from the directory entry, before a byte is read: a huge
// or non-regular file is never loaded into memory just to be refused.
function readCapped(fs, target, limits = {}) {
  const max = limits.maxImportBytes ?? MAX_IMPORT_BYTES
  const stat = fs.statSync(target)
  if (!stat.isFile() || stat.size > max)
    throw new Error('The file is too large to be a storeops data file.')
  return fs.readFileSync(target, 'utf8')
}

/** Parse and check a storeops data/export file's outer shape. Throws with
 *  a plain reason; returns a null-prototype { key: string } object. */
function parseDataFile(text, limits = {}) {
  return parseDataFileFull(text, limits).data
}

function parseDataFileFull(text, limits = {}) {
  const maxImport = limits.maxImportBytes ?? MAX_IMPORT_BYTES
  const maxValue = limits.maxValueBytes ?? MAX_VALUE_BYTES
  if (typeof text !== 'string' || Buffer.byteLength(text) > maxImport)
    throw new Error('The file is too large to be a storeops data file.')
  let parsed
  try { parsed = JSON.parse(text) } catch { throw new Error('The file is not valid JSON.') }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    throw new Error('The file is not a storeops data file.')
  const fields = Object.keys(parsed)
  if (fields.some((f) => !['app', 'version', 'data', 'exportedAt'].includes(f)))
    throw new Error('The file has fields a storeops data file never has.')
  if (parsed.app !== 'storeops' || parsed.version !== 1)
    throw new Error('The file is not a storeops version 1 data file.')
  if (typeof parsed.data !== 'object' || parsed.data === null || Array.isArray(parsed.data))
    throw new Error('The file has no data section.')
  if ('exportedAt' in parsed && (typeof parsed.exportedAt !== 'string' ||
      Number.isNaN(Date.parse(parsed.exportedAt))))
    throw new Error('The file has an export date a storeops export never has.')
  const data = Object.create(null)
  for (const [key, value] of Object.entries(parsed.data)) {
    checkKey(key) // also rejects __proto__, paths, anything not ours
    checkValue(key, value, maxValue)
    data[key] = value
  }
  return { data, exportedAt: parsed.exportedAt ?? null }
}

/** An import must look like a real export, not just a well-shaped file:
 *  games key present (non-empty is inspectImport's bar, below), base
 *  keys JSON arrays, the draft an object or null. `.backup` raws may
 *  legitimately be unparseable -- that is why the app kept them -- so they
 *  are not JSON-checked. */
function validateImport(text, limits = {}) {
  return checkedImport(text, limits).data
}

function checkedImport(text, limits = {}) {
  const { data, exportedAt } = parseDataFileFull(text, limits)
  if (!('storeops.games.v1' in data))
    throw new Error('The file has no games in it, so it is not a storeops export.')
  const lengths = {}
  for (const key of BASE_KEYS) {
    if (!(key in data)) { lengths[key] = 0; continue }
    let value
    try { value = JSON.parse(data[key]) } catch { throw new Error(`${key} is not valid JSON.`) }
    if (!Array.isArray(value)) throw new Error(`${key} should be a list of records.`)
    lengths[key] = value.length
  }
  if (DRAFT_KEY in data) {
    let draft
    try { draft = JSON.parse(data[DRAFT_KEY]) } catch { throw new Error('The sales draft is not valid JSON.') }
    if (draft !== null && (typeof draft !== 'object' || Array.isArray(draft)))
      throw new Error('The sales draft has the wrong shape.')
  }
  return { data, exportedAt, counts: {
    games: lengths[BASE_KEYS[0]], books: lengths[BASE_KEYS[1]],
    sales: lengths[BASE_KEYS[2]], closes: lengths[BASE_KEYS[3]] } }
}

/** What an actual import or restore requires, on top of validateImport's
 *  shape checks: at least one game. A well-shaped but empty file (a fresh
 *  install's export, a truncated backup) must never replace a real store.
 *  validateImport alone stays the shape layer; every path that replaces
 *  data goes through here. */
function inspectImport(text, limits = {}) {
  const inspected = checkedImport(text, limits)
  if (inspected.counts.games === 0)
    throw new Error('The file has no games in it (the games list is empty), ' +
      'so it cannot replace the current data.')
  return inspected
}

/** The import confirm dialog's facts: which file, what is in it, and when
 *  it was exported -- so "replace everything?" is never a blind click. */
function describeImport(filename, inspected) {
  const c = inspected.counts
  return `File: ${filename}\n` +
    `Exported: ${inspected.exportedAt ?? 'not recorded (a data file, not an export)'}\n` +
    `Contains: ${c.games} games, ${c.books} books, ${c.sales} sales entries, ` +
    `${c.closes} day closes.`
}

function createStore(dir, options = {}) {
  const fs = options.fs ?? require('node:fs')
  const now = options.now ?? (() => new Date())
  const limits = { maxValueBytes: options.maxValueBytes, maxImportBytes: options.maxImportBytes }
  const file = path.join(dir, 'storeops-data.json')
  const backupDir = path.join(dir, 'backups')
  let data = Object.create(null)
  let error = null

  if (fs.existsSync(file)) {
    try {
      data = parseDataFile(readCapped(fs, file, limits), limits)
    } catch (e) {
      error = `The data file could not be read (${e.message}) File: ${file}. ` +
        'Nothing has been overwritten. Restore the latest daily backup, or import an export.'
    }
  }

  const serialize = (d) => JSON.stringify({ app: 'storeops', version: 1, data: d }, null, 2) + '\n'

  function persist(next) {
    const text = serialize(next)
    // The whole file is capped, not just each value: many large keys must
    // never add up to a file this app would refuse to reopen. Thrown before
    // anything is written, so it surfaces like any other failed save.
    if (Buffer.byteLength(text) > (limits.maxImportBytes ?? MAX_IMPORT_BYTES))
      throw new Error('The data file would be too large to save safely. Nothing was saved.')
    fs.mkdirSync(dir, { recursive: true })
    writeFileAtomic(file, text, fs)
    data = next // memory commits only after disk did
  }

  // Before the first write of a day: the backup is the state the day began
  // with. Only daily-pattern files are ever pruned; anything else in the
  // folder (before-import copies, the user's own files) is left alone.
  function ensureDailyBackup() {
    if (!fs.existsSync(file)) return
    const name = `storeops-${localDate(now())}.json`
    if (fs.existsSync(path.join(backupDir, name))) return
    fs.mkdirSync(backupDir, { recursive: true })
    // Atomic like every other write: a crash mid-copy must not leave a
    // half-written file wearing a daily backup's name (it would also block
    // today's real backup, which is skipped when the name exists).
    const target = path.join(backupDir, name)
    fs.copyFileSync(file, target + '.tmp')
    const fd = fs.openSync(target + '.tmp', 'r+')
    try { fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
    fs.renameSync(target + '.tmp', target)
    const daily = fs.readdirSync(backupDir).filter((f) => DAILY.test(f)).sort()
    for (const old of daily.slice(0, Math.max(0, daily.length - KEEP_DAILY)))
      fs.unlinkSync(path.join(backupDir, old))
  }

  function unique(target) {
    let candidate = target
    for (let n = 1; fs.existsSync(candidate); n++)
      candidate = target.replace(/\.json$/, `-${n}.json`)
    return candidate
  }

  function healthy() {
    if (error) throw new Error(error)
  }
  function write(mutate) {
    healthy()
    const next = Object.assign(Object.create(null), data)
    mutate(next)
    ensureDailyBackup()
    persist(next)
  }

  return {
    storageError: () => error,
    getItem(key) { checkKey(key); healthy(); return key in data ? data[key] : null },
    setItem(key, value) {
      checkKey(key)
      checkValue(key, value, limits.maxValueBytes ?? MAX_VALUE_BYTES)
      write((next) => { next[key] = value })
    },
    removeItem(key) { checkKey(key); write((next) => { delete next[key] }) },
    exportText() {
      healthy()
      return JSON.stringify({ app: 'storeops', version: 1,
        exportedAt: now().toISOString(), data }, null, 2) + '\n'
    },
    importText(text) {
      const next = inspectImport(text, limits).data // throws before anything moves
      if (fs.existsSync(file)) {
        fs.mkdirSync(backupDir, { recursive: true })
        fs.copyFileSync(file, unique(path.join(backupDir,
          `storeops-before-import-${stamp(now())}.json`)))
      }
      persist(next)
      error = null
    },
    restoreLatestBackup() {
      if (!error) throw new Error('The data file is not corrupt; nothing to restore.')
      const names = (fs.existsSync(backupDir) ? fs.readdirSync(backupDir) : [])
        .filter((f) => DAILY.test(f)).sort().reverse()
      for (const name of names) {
        let restored
        // A backup must pass the same bar as an import, empty included:
        // well-shaped junk is skipped, never restored over a real store.
        try { restored = inspectImport(readCapped(fs, path.join(backupDir, name), limits), limits).data }
        catch { continue }
        // Copy the corrupt file aside, never move it: if the persist below
        // fails, the corrupt file is still exactly where it was. Moving it
        // first meant a failed restore left NO data file, which the next
        // launch would read as a brand-new empty store.
        if (fs.existsSync(file))
          fs.copyFileSync(file, unique(path.join(dir, `storeops-data.corrupt-${stamp(now())}.json`)))
        persist(restored)
        error = null
        return name
      }
      throw new Error('No valid backup was found. Import an export instead.')
    },
  }
}

module.exports = { ALLOWED_KEYS, MAX_VALUE_BYTES, MAX_IMPORT_BYTES, createStore,
  validateImport, inspectImport, describeImport, writeFileAtomic }
