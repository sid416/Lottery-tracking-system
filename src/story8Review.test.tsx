/// <reference types="node" />
// Story 8 review regressions: a failed restore must never delete the data
// file, backups/exports are atomic, size caps bite before reads and on the
// whole file, empty imports/backups are refused, IPC and draft failures are
// visible, and the installer workflow/config stay hardened.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as fs from 'node:fs'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createStore, describeImport, inspectImport, writeFileAtomic }
  from '../electron/storage.cjs'
import DesktopData from './DesktopData'
import SalesView from './SalesView'
import { saveBooks } from './books'
import { saveGames } from './games'
import { saveDraft } from './sales'
import type { DesktopBridge } from './storage'

const GAMES = 'storeops.games.v1'
const BOOKS = 'storeops.books.v1'
const SALES = 'storeops.sales.v1'
const gamesJson = JSON.stringify([{ number: '90001', name: 'Sample Crossword', priceCents: 500, ticketsPerBook: 60 }])
const wrap = (data: Record<string, string>, extra = {}) =>
  JSON.stringify({ app: 'storeops', version: 1, data, ...extra })

let dir: string
const clock = new Date(2026, 11, 19, 10, 0, 0)
const now = () => clock
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'storeops-review-')); localStorage.clear() })
afterEach(() => vi.restoreAllMocks())
const dataFile = () => join(dir, 'storeops-data.json')
const backupFile = (name: string) => join(dir, 'backups', name)
function seedBackup(name: string, text: string) {
  mkdirSync(join(dir, 'backups'), { recursive: true })
  writeFileSync(backupFile(name), text)
}

describe('review: restore cannot lose the data file', () => {
  it('persist failing mid-restore leaves the corrupt file in place, still corrupt', () => {
    seedBackup('storeops-2026-12-18.json', wrap({ [GAMES]: gamesJson }))
    writeFileSync(dataFile(), 'corrupt!')
    // The move-aside (if it were a rename) would succeed; the atomic
    // persist rename is the one that fails, as in a power cut.
    const crashing = { ...fs, renameSync: (from: string, to: string) => {
      if (String(from).endsWith('.tmp')) throw new Error('power cut')
      return fs.renameSync(from, to)
    } }
    const store = createStore(dir, { now, fs: crashing as typeof fs })
    expect(() => store.restoreLatestBackup()).toThrow(/power cut/)
    expect(existsSync(dataFile())).toBe(true) // never a missing file = empty store
    expect(readFileSync(dataFile(), 'utf8')).toBe('corrupt!')
    expect(store.storageError()).toBeTruthy()
    expect(createStore(dir, { now }).storageError()).toBeTruthy() // reopen: not empty
    const preserved = readdirSync(dir).filter((f) => f.includes('.corrupt-'))
    expect(preserved).toHaveLength(1) // a copy was still kept aside
    expect(readFileSync(join(dir, preserved[0]), 'utf8')).toBe('corrupt!')
    // And a retry without the crash still works.
    expect(createStore(dir, { now }).restoreLatestBackup()).toBe('storeops-2026-12-18.json')
  })

  it('restore validates like an import: empty, games-less and misshapen backups are skipped', () => {
    seedBackup('storeops-2026-12-15.json', wrap({ [GAMES]: gamesJson }))
    seedBackup('storeops-2026-12-16.json', wrap({ [GAMES]: gamesJson, [SALES]: '{}' }))
    seedBackup('storeops-2026-12-17.json', wrap({ [BOOKS]: '[]' }))
    seedBackup('storeops-2026-12-18.json', wrap({ [GAMES]: '[]' })) // newest, but empty
    writeFileSync(dataFile(), 'corrupt!')
    const store = createStore(dir, { now })
    expect(store.restoreLatestBackup()).toBe('storeops-2026-12-15.json')
    expect(store.getItem(GAMES)).toBe(gamesJson)
  })

  it('an oversize backup is skipped without being read', () => {
    seedBackup('storeops-2026-12-17.json', wrap({ [GAMES]: gamesJson }))
    seedBackup('storeops-2026-12-18.json', 'x'.repeat(2000))
    writeFileSync(dataFile(), 'corrupt!')
    const reads: string[] = []
    const tracking = { ...fs, readFileSync: (p: string, enc: string) => {
      reads.push(String(p)); return fs.readFileSync(p, enc as 'utf8')
    } }
    const store = createStore(dir, { now, maxImportBytes: 1000, fs: tracking as typeof fs })
    expect(store.restoreLatestBackup()).toBe('storeops-2026-12-17.json')
    expect(reads.some((p) => p.includes('2026-12-18'))).toBe(false)
  })
})

describe('review: atomicity and size caps', () => {
  it('a failed daily backup leaves no half-written daily file and saves nothing', () => {
    createStore(dir, { now }).setItem(GAMES, gamesJson)
    const crashing = { ...fs, renameSync: (from: string, to: string) => {
      if (String(to).includes('backups')) throw new Error('power cut')
      return fs.renameSync(from, to)
    } }
    const store = createStore(dir, { now, fs: crashing as typeof fs })
    expect(() => store.setItem(BOOKS, '[]')).toThrow(/power cut/)
    expect(existsSync(backupFile('storeops-2026-12-19.json'))).toBe(false)
    expect(store.getItem(BOOKS)).toBeNull()
    expect(createStore(dir, { now }).getItem(GAMES)).toBe(gamesJson)
  })

  it('the whole data file has a cap: an oversize save throws visibly, old data intact', () => {
    const store = createStore(dir, { now, maxImportBytes: 200 })
    store.setItem(GAMES, '[]')
    expect(() => store.setItem(BOOKS, 'x'.repeat(150))).toThrow(/too large.*nothing was saved/i)
    expect(store.getItem(BOOKS)).toBeNull() // memory did not run ahead
    const reopened = createStore(dir, { now, maxImportBytes: 200 })
    expect(reopened.storageError()).toBeNull() // never wrote a file it cannot reopen
    expect(reopened.getItem(GAMES)).toBe('[]')
  })

  it('an oversize data file is refused before it is read', () => {
    writeFileSync(dataFile(), 'x'.repeat(500))
    const reads: string[] = []
    const tracking = { ...fs, readFileSync: (p: string, enc: string) => {
      reads.push(String(p)); return fs.readFileSync(p, enc as 'utf8')
    } }
    const store = createStore(dir, { now, maxImportBytes: 200, fs: tracking as typeof fs })
    expect(store.storageError()).toMatch(/too large/i)
    expect(reads).toEqual([])
  })

  it('atomic file write: a failed rename keeps the old export, success leaves no temp', () => {
    const target = join(dir, 'storeops-backup.json')
    writeFileSync(target, 'previous export')
    const crashing = { ...fs, renameSync: () => { throw new Error('power cut') } }
    expect(() => writeFileAtomic(target, 'new export', crashing as typeof fs)).toThrow(/power cut/)
    expect(readFileSync(target, 'utf8')).toBe('previous export')
    writeFileAtomic(target, 'new export')
    expect(readFileSync(target, 'utf8')).toBe('new export')
    expect(existsSync(target + '.tmp')).toBe(false)
  })
})

describe('review: import refuses empty and says what it contains', () => {
  it('empty games are rejected at import, changing nothing', () => {
    const store = createStore(dir, { now })
    store.setItem(GAMES, gamesJson)
    expect(() => store.importText(wrap({ [GAMES]: '[]', [BOOKS]: '[]' }))).toThrow(/no games/i)
    expect(store.getItem(GAMES)).toBe(gamesJson)
    expect(existsSync(join(dir, 'backups')) ? readdirSync(join(dir, 'backups')) : []).toEqual([])
  })

  it('the confirm text names the file, the counts and when it was exported', () => {
    const text = wrap({
      [GAMES]: gamesJson,
      [BOOKS]: JSON.stringify([{ a: 1 }, { b: 2 }]),
      [SALES]: JSON.stringify([{ c: 3 }]),
    }, { exportedAt: '2026-12-18T15:04:05.000Z' })
    const inspected = inspectImport(text)
    expect(inspected.counts).toEqual({ games: 1, books: 2, sales: 1, closes: 0 })
    expect(inspected.exportedAt).toBe('2026-12-18T15:04:05.000Z')
    const shown = describeImport('storeops-backup-2026-12-18.json', inspected)
    expect(shown).toContain('storeops-backup-2026-12-18.json')
    expect(shown).toMatch(/1 games, 2 books, 1 sales entries, 0 day closes/)
    expect(shown).toContain('2026-12-18T15:04:05.000Z')
    // A raw data file has no export date; say so instead of inventing one.
    expect(describeImport('storeops-data.json', inspectImport(wrap({ [GAMES]: gamesJson }))))
      .toMatch(/not recorded/i)
    expect(() => inspectImport(wrap({ [GAMES]: gamesJson }, { exportedAt: 42 }))).toThrow()
  })
})

describe('review: failures are visible in the UI', () => {
  it('a rejected async IPC call is an alert, not silence', async () => {
    const bridge: DesktopBridge = {
      getItem: () => null, setItem: () => {}, removeItem: () => {}, storageError: () => null,
      exportData: async () => { throw new Error('IPC channel closed') },
      importData: async () => { throw new Error('dialog died') },
      restoreBackup: async () => ({ ok: true, message: 'ok' }),
    }
    const reload = vi.fn()
    render(<DesktopData bridge={bridge} reload={reload} />)
    await userEvent.setup().click(screen.getByRole('button', { name: /export data/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/IPC channel closed/)
    await userEvent.setup().click(screen.getByRole('button', { name: /import data/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/dialog died/)
    expect(reload).not.toHaveBeenCalled()
  })

  it('saveDraft reports failure, and Sales entry shows it', async () => {
    expect(saveDraft({ getItem: () => null, setItem: () => { throw new Error('full') } }, null))
      .toBe(false)
    expect(saveDraft(localStorage, null)).toBe(true)
    saveGames(localStorage, [{ number: '1975', name: 'Sample Crossword', priceCents: 500, ticketsPerBook: 60 }])
    saveBooks(localStorage, [{ gameNumber: '1975', serial: '111222', status: 'active',
      receivedDate: '2026-12-18', receivedTicket: 0, location: { kind: 'green', slot: 7 },
      activatedDate: '2026-12-18', startingTicket: 0, currentTicket: 35 }])
    const original = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
      if (k === 'storeops.sales.v1.draft') throw new Error('full')
      return original.call(this, k, v)
    })
    render(<SalesView />)
    await userEvent.setup().type(screen.getByLabelText(/ticket barcode/i), '1975-111222-039{enter}')
    expect(screen.getByRole('alert')).toHaveTextContent(/draft could not be saved/i)
    expect(screen.getByText(/register total: \$20\.00/i)).toBeInTheDocument() // count still on screen
  })
})

describe('review: installer workflow and config stay hardened', () => {
  it('least-privilege CI, no publish, no elevation, lockfile version in sync', () => {
    const root = process.cwd()
    const workflow = readFileSync(join(root, '.github/workflows/windows-installer.yml'), 'utf8')
    expect(workflow).toMatch(/permissions:\s*\n\s+contents: read/)
    expect(workflow).toContain('persist-credentials: false')
    expect(workflow).toContain('--publish never')
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
    expect(pkg.build.nsis.allowElevation).toBe(false)
    const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))
    expect(lock.version).toBe(pkg.version)
    expect(lock.packages[''].version).toBe(pkg.version)
  })
})
