/// <reference types="node" />
// Desktop data file (electron/storage.cjs) tested in Node through the
// normal vitest run, so it is inside `npm run check` without editing the
// gate. No Electron import: main.cjs wiring is not covered here (PLAN).
import * as fs from 'node:fs'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { ALLOWED_KEYS, MAX_IMPORT_BYTES, MAX_VALUE_BYTES, createStore, validateImport }
  from '../electron/storage.cjs'

const GAMES = 'storeops.games.v1'
const BOOKS = 'storeops.books.v1'
const SALES = 'storeops.sales.v1'
const gamesJson = JSON.stringify([{ number: '90001', name: 'Sample Crossword', priceCents: 500, ticketsPerBook: 60 }])

let dir: string
let clock: Date
const now = () => clock
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'storeops-test-'))
  clock = new Date(2026, 11, 19, 10, 0, 0) // local Dec 19, 2026
})
const dataFile = () => join(dir, 'storeops-data.json')
const backups = () => { try { return readdirSync(join(dir, 'backups')).sort() } catch { return [] } }

describe('desktop storage: data file', () => {
  it('first run is empty, writes round-trip across a reopen, remove works', () => {
    const store = createStore(dir, { now })
    expect(store.storageError()).toBeNull()
    expect(store.getItem(GAMES)).toBeNull()
    store.setItem(GAMES, gamesJson)
    store.setItem('storeops.sales.v1.draft', 'null')
    const reopened = createStore(dir, { now })
    expect(reopened.getItem(GAMES)).toBe(gamesJson)
    reopened.removeItem('storeops.sales.v1.draft')
    expect(createStore(dir, { now }).getItem('storeops.sales.v1.draft')).toBeNull()
    expect(JSON.parse(readFileSync(dataFile(), 'utf8')))
      .toMatchObject({ app: 'storeops', version: 1 })
  })

  it('allowlist is exactly the app keys and their backup variants', () => {
    expect([...ALLOWED_KEYS].sort()).toEqual([
      'storeops.books.v1', 'storeops.books.v1.backup', 'storeops.books.v1.backup.latest',
      'storeops.closes.v1', 'storeops.closes.v1.backup', 'storeops.closes.v1.backup.latest',
      'storeops.games.v1', 'storeops.games.v1.backup', 'storeops.games.v1.backup.latest',
      'storeops.sales.v1', 'storeops.sales.v1.backup', 'storeops.sales.v1.backup.latest',
      'storeops.sales.v1.draft', 'storeops.sales.v1.draft.backup',
      'storeops.sales.v1.draft.backup.latest',
    ])
    const store = createStore(dir, { now })
    for (const key of ['../evil', 'storeops.games.v1/../../etc', '__proto__', 'constructor',
      'storeops.settings.v1', 'storeops.games.v2', '', 'storeops.games.v1 ']) {
      expect(() => store.getItem(key), key).toThrow(/unknown storage key/i)
      expect(() => store.setItem(key, '[]'), key).toThrow(/unknown storage key/i)
      expect(() => store.removeItem(key), key).toThrow(/unknown storage key/i)
    }
    expect(fs.existsSync(join(dir, '..', 'evil'))).toBe(false)
  })

  it('values must be strings under the cap', () => {
    expect(MAX_VALUE_BYTES).toBe(64 * 1024 * 1024)
    expect(MAX_IMPORT_BYTES).toBe(128 * 1024 * 1024)
    const store = createStore(dir, { now, maxValueBytes: 10 })
    expect(() => store.setItem(GAMES, 'x'.repeat(11))).toThrow(/too large/i)
    // @ts-expect-error runtime check: IPC can hand main anything
    expect(() => store.setItem(GAMES, 42)).toThrow(/string/i)
    expect(store.getItem(GAMES)).toBeNull()
  })

  it('a failed rename (crash mid-write) leaves the old file and old memory', () => {
    createStore(dir, { now }).setItem(GAMES, gamesJson)
    const crashing = { ...fs, renameSync: () => { throw new Error('power cut') } }
    const store = createStore(dir, { now, fs: crashing })
    expect(() => store.setItem(GAMES, '[]')).toThrow(/power cut/)
    expect(store.getItem(GAMES)).toBe(gamesJson) // memory did not run ahead of disk
    expect(createStore(dir, { now }).getItem(GAMES)).toBe(gamesJson)
  })

  it('a leftover temp file from a crash is ignored, not read', () => {
    createStore(dir, { now }).setItem(GAMES, gamesJson)
    writeFileSync(dataFile() + '.tmp', '{"app":"storeops","version":1,"data":{}}')
    expect(createStore(dir, { now }).getItem(GAMES)).toBe(gamesJson)
  })
})

describe('desktop storage: daily backups', () => {
  it('first write of a day backs up the state the day began with; once per day', () => {
    const store = createStore(dir, { now })
    store.setItem(GAMES, gamesJson)
    expect(backups()).toEqual([]) // first run: nothing existed to back up
    store.setItem(BOOKS, '[]')
    expect(backups()).toEqual(['storeops-2026-12-19.json'])
    // the backup is the pre-write state: games, no books yet
    const backed = JSON.parse(readFileSync(join(dir, 'backups', backups()[0]), 'utf8'))
    expect(backed.data).toEqual({ [GAMES]: gamesJson })
    clock = new Date(2026, 11, 20, 9, 0, 0) // app left open across midnight
    store.setItem(SALES, '[]')
    store.setItem(SALES, '[]')
    expect(backups()).toEqual(['storeops-2026-12-19.json', 'storeops-2026-12-20.json'])
  })

  it('keeps the newest 14 daily backups and never deletes other files', () => {
    const store = createStore(dir, { now })
    store.setItem(GAMES, gamesJson)
    for (let day = 1; day <= 20; day++) {
      clock = new Date(2027, 0, day, 9, 0, 0)
      store.setItem(BOOKS, '[]')
      if (day === 1) writeFileSync(join(dir, 'backups', 'keep-me.txt'), 'mine')
    }
    const daily = backups().filter((f) => f.endsWith('.json'))
    expect(daily).toHaveLength(14)
    expect(daily[0]).toBe('storeops-2027-01-07.json')
    expect(daily[13]).toBe('storeops-2027-01-20.json')
    expect(backups()).toContain('keep-me.txt')
  })
})

describe('desktop storage: corruption fails closed', () => {
  it('corrupt file: every operation throws, file untouched, never an empty store', () => {
    writeFileSync(dataFile(), '{not json')
    const store = createStore(dir, { now })
    expect(store.storageError()).toMatch(/could not be read/i)
    expect(() => store.getItem(GAMES)).toThrow()
    expect(() => store.setItem(GAMES, gamesJson)).toThrow()
    expect(() => store.removeItem(GAMES)).toThrow()
    expect(() => store.exportText()).toThrow()
    expect(readFileSync(dataFile(), 'utf8')).toBe('{not json')
  })

  it('a valid-JSON file with an unknown key or wrong app is also corrupt', () => {
    writeFileSync(dataFile(), JSON.stringify({ app: 'storeops', version: 1, data: { evil: 'x' } }))
    expect(createStore(dir, { now }).storageError()).toMatch(/could not be read/i)
    writeFileSync(dataFile(), JSON.stringify({ app: 'other', version: 1, data: {} }))
    expect(createStore(dir, { now }).storageError()).toMatch(/could not be read/i)
  })

  it('restore takes the newest valid backup, preserves the corrupt file', () => {
    const store = createStore(dir, { now })
    store.setItem(GAMES, gamesJson)
    store.setItem(BOOKS, '[]') // creates Dec 19 backup (games only)
    clock = new Date(2026, 11, 20, 9, 0, 0)
    store.setItem(SALES, '[]') // creates Dec 20 backup (games + books)
    writeFileSync(join(dir, 'backups', 'storeops-2026-12-21.json'), 'junk') // newest, invalid
    writeFileSync(dataFile(), 'corrupt!')
    const broken = createStore(dir, { now })
    expect(broken.storageError()).toBeTruthy()
    expect(broken.restoreLatestBackup()).toBe('storeops-2026-12-20.json')
    expect(broken.storageError()).toBeNull()
    expect(broken.getItem(GAMES)).toBe(gamesJson)
    expect(broken.getItem(BOOKS)).toBe('[]')
    expect(broken.getItem(SALES)).toBeNull() // honestly the start-of-day state
    const preserved = readdirSync(dir).filter((f) => f.includes('.corrupt-'))
    expect(preserved).toHaveLength(1)
    expect(readFileSync(join(dir, preserved[0]), 'utf8')).toBe('corrupt!')
    expect(createStore(dir, { now }).getItem(GAMES)).toBe(gamesJson) // durable
  })

  it('restore with no valid backup is refused; restore when healthy is refused', () => {
    writeFileSync(dataFile(), 'corrupt!')
    expect(() => createStore(dir, { now }).restoreLatestBackup()).toThrow(/no valid backup/i)
    const healthy = createStore(mkdtempSync(join(tmpdir(), 'storeops-test-')), { now })
    healthy.setItem(GAMES, gamesJson)
    expect(() => healthy.restoreLatestBackup()).toThrow(/not corrupt/i)
  })
})

describe('desktop storage: export / import', () => {
  it('round-trips, and import backs up the current data first', () => {
    const a = createStore(dir, { now })
    a.setItem(GAMES, gamesJson)
    a.setItem('storeops.games.v1.backup', 'unparseable raw kept by the app')
    const exported = a.exportText()
    expect(JSON.parse(exported)).toMatchObject({ app: 'storeops', version: 1 })

    const dirB = mkdtempSync(join(tmpdir(), 'storeops-test-'))
    const b = createStore(dirB, { now })
    b.setItem(GAMES, '[]')
    b.importText(exported)
    expect(b.getItem(GAMES)).toBe(gamesJson)
    expect(b.getItem('storeops.games.v1.backup')).toBe('unparseable raw kept by the app')
    const before = readdirSync(join(dirB, 'backups')).filter((f) => f.includes('before-import'))
    expect(before).toHaveLength(1)
    expect(JSON.parse(readFileSync(join(dirB, 'backups', before[0]), 'utf8')).data)
      .toEqual({ [GAMES]: '[]' })
    expect(createStore(dirB, { now }).getItem(GAMES)).toBe(gamesJson)
  })

  it('import can recover a corrupt store, preserving the corrupt file', () => {
    const good = createStore(mkdtempSync(join(tmpdir(), 'storeops-test-')), { now })
    good.setItem(GAMES, gamesJson)
    writeFileSync(dataFile(), 'corrupt!')
    const broken = createStore(dir, { now })
    broken.importText(good.exportText())
    expect(broken.storageError()).toBeNull()
    expect(broken.getItem(GAMES)).toBe(gamesJson)
    const before = backups().filter((f) => f.includes('before-import'))
    expect(readFileSync(join(dir, 'backups', before[0]), 'utf8')).toBe('corrupt!')
  })

  it('invalid imports are rejected and change nothing', () => {
    const store = createStore(dir, { now })
    store.setItem(GAMES, gamesJson)
    const wrap = (data: unknown, extra = {}) =>
      JSON.stringify({ app: 'storeops', version: 1, data, ...extra })
    const bad = [
      'not json', '[]', '"text"', 'null',
      JSON.stringify({ app: 'other', version: 1, data: { [GAMES]: '[]' } }),
      JSON.stringify({ app: 'storeops', version: 2, data: { [GAMES]: '[]' } }),
      wrap({ [GAMES]: '[]' }, { surprise: true }),
      wrap({}), // empty would wipe the store
      wrap({ [BOOKS]: '[]' }), // no games: not a real export
      wrap({ [GAMES]: '[]', '../evil': 'x' }),
      wrap({ [GAMES]: '[]', 'storeops.settings.v1': '{}' }),
      wrap({ [GAMES]: 42 }),
      wrap({ [GAMES]: 'not json' }),
      wrap({ [GAMES]: '{}' }), // base keys are arrays
      wrap({ [GAMES]: '[]', 'storeops.sales.v1.draft': '[]' }), // draft is object-or-null
      wrap({ [GAMES]: '[]', 'storeops.sales.v1.draft': '"text"' }),
    ]
    for (const text of bad) {
      expect(() => store.importText(text), text).toThrow()
      expect(store.getItem(GAMES)).toBe(gamesJson)
    }
    expect(backups().filter((f) => f.includes('before-import'))).toEqual([])
  })

  it('size caps: whole import and each value', () => {
    const text = JSON.stringify({ app: 'storeops', version: 1, data: { [GAMES]: '[]' } })
    expect(() => validateImport(text, { maxImportBytes: 10 })).toThrow(/too large/i)
    expect(() => validateImport(text, { maxValueBytes: 1 })).toThrow(/too large/i)
    expect(validateImport(text)).toEqual({ [GAMES]: '[]' })
    // a null draft is a real stored value and imports fine
    expect(validateImport(JSON.stringify({ app: 'storeops', version: 1,
      data: { [GAMES]: '[]', 'storeops.sales.v1.draft': 'null' } })))
      .toMatchObject({ 'storeops.sales.v1.draft': 'null' })
  })
})
