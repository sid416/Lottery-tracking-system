import { describe, expect, it } from 'vitest'
import { activateBook, type Book } from './books'
import type { Game } from './games'
import {
  appendSales, commitSales, historyConflict, loadDraft, loadSales, markCompleted, saveDraft, saveSales,
  scanSale, sessionTotal, unscannedBooks, type SaleEntry,
} from './sales'

const DATE = '2026-12-19'
const games: Game[] = [{ number: '1975', name: 'Sample Crossword', priceCents: 500, ticketsPerBook: 60 }]
const nearEnd: Book = { gameNumber: '1975', serial: '555666', status: 'active', receivedDate: DATE,
  receivedTicket: 0, location: { kind: 'green', slot: 8 }, activatedDate: DATE, startingTicket: 0, currentTicket: 55 }
const other: Book = { ...nearEnd, serial: '111222', location: { kind: 'green', slot: 7 }, currentTicket: 35 }
const inv: Book = { gameNumber: '1975', serial: '333444', status: 'inventory', receivedDate: DATE, receivedTicket: 0 }
const done: Book = { gameNumber: '1975', serial: '999000', status: 'completed', receivedDate: DATE,
  receivedTicket: 0, activatedDate: DATE, startingTicket: 0, currentTicket: 60 }
const msg = (r: ReturnType<typeof markCompleted>) => ('errors' in r ? r.errors.join(' ') : '')
const ok = (r: ReturnType<typeof markCompleted>) => r as { entries: SaleEntry[]; entry: SaleEntry; updated: boolean }

describe('markCompleted: final sale', () => {
  it('last 55, 60 tickets, $5 = 5 tickets = $25, price snapshotted, kind completed', () => {
    const r = markCompleted([nearEnd], games, [], '1975-555666', DATE, 'sess1')
    expect(r).toMatchObject({ updated: false, entry: { id: 'sess1:1975-555666', kind: 'completed',
      date: DATE, lastTicket: 55, currentTicket: 60, sold: 5, priceCents: 500, amountCents: 2500 } })
    // a later price edit cannot rewrite the snapshotted entry
    expect(ok(r).entry.priceCents).toBe(500)
  })
  it('a book last counted at 0 and now sold out records the whole book', () => {
    expect(markCompleted([{ ...nearEnd, currentTicket: 0 }], games, [], '1975-555666', DATE))
      .toMatchObject({ entry: { sold: 60, amountCents: 30000 } })
  })
  it('rejects unknown, inventory, completed, missing game, unreal date', () => {
    expect(msg(markCompleted([nearEnd], games, [], '1975-000001', DATE))).toMatch(/unknown/i)
    expect(msg(markCompleted([inv], games, [], '1975-333444', DATE))).toMatch(/not active|inventory/i)
    expect(msg(markCompleted([done], games, [], '1975-999000', DATE))).toMatch(/not active|completed/i)
    expect(msg(markCompleted([nearEnd], [], [], '1975-555666', DATE))).toMatch(/game/i)
    for (const d of ['', '2026-02-30', 'junk'])
      expect('errors' in markCompleted([nearEnd], games, [], '1975-555666', d)).toBe(true)
  })
  it('zero remaining or impossible active ticket is rejected, no money invented', () => {
    for (const currentTicket of [60, 61, 999])
      expect(msg(markCompleted([{ ...nearEnd, currentTicket }], games, [], '1975-555666', DATE)))
        .toMatch(/nothing|remaining|impossible|ticket/i)
  })
})

describe('idempotency and one entry per book', () => {
  it('re-marking the same session rewrites one entry; retried append never double-counts', () => {
    const first = ok(markCompleted([nearEnd], games, [], '1975-555666', DATE, 'sess1'))
    const again = ok(markCompleted([nearEnd], games, first.entries, '1975-555666', DATE, 'sess1'))
    expect(again.updated).toBe(true)
    expect(again.entries).toHaveLength(1)
    expect(sessionTotal(again.entries)).toEqual({ tickets: 5, cents: 2500 })
    expect(appendSales(appendSales([], again.entries), again.entries)).toHaveLength(1)
  })
  it('marking after a scan replaces it from the stored last ticket, never scan + remainder', () => {
    const scanned = ok(scanSale([nearEnd], games, [], '1975-555666-057', DATE, 'sess1'))
    expect(scanned.entry).toMatchObject({ kind: 'scan', sold: 2, amountCents: 1000 })
    const marked = ok(markCompleted([nearEnd], games, scanned.entries, '1975-555666', DATE, 'sess1'))
    expect(marked.entries).toHaveLength(1)
    expect(marked.entry).toMatchObject({ kind: 'completed', lastTicket: 55, sold: 5, amountCents: 2500 })
    // and a correcting scan before submit replaces the completed entry
    const corrected = ok(scanSale([nearEnd], games, marked.entries, '1975-555666-057', DATE, 'sess1'))
    expect(corrected.entries).toHaveLength(1)
    expect(corrected.entry).toMatchObject({ kind: 'scan', currentTicket: 57 })
  })
})

describe('commit, location, unscanned list', () => {
  it('commit completes the book, frees the slot for reuse, and is repeatable', () => {
    const r = ok(markCompleted([nearEnd, other], games, [], '1975-555666', DATE, 'sess1'))
    const books = commitSales([nearEnd, other, inv], r.entries)
    expect(books[0]).toMatchObject({ status: 'completed', currentTicket: 60 })
    expect(books[0].location).toBeUndefined()
    expect(books[1]).toEqual(other)
    expect(commitSales(books, r.entries)).toEqual(books)
    // the freed green slot 8 takes an inventory book
    const reused = activateBook(books, '1975-333444', 'green', '8', DATE)
    expect(reused).toMatchObject({ books: expect.arrayContaining([
      expect.objectContaining({ serial: '333444', status: 'active', location: { kind: 'green', slot: 8 } })]) })
    // a later session cannot mark the completed book again
    expect('errors' in markCompleted(books, games, [], '1975-555666', DATE, 'sess2')).toBe(true)
  })
  it('unscanned excludes scanned (incl. zero-sale), completed entries, inventory, completed', () => {
    const all = [nearEnd, other, inv, done]
    expect(unscannedBooks(all, []).map((b) => b.serial)).toEqual(['555666', '111222'])
    const zero = ok(scanSale(all, games, [], '1975-111222-035', DATE, 'sess1'))
    expect(unscannedBooks(all, zero.entries).map((b) => b.serial)).toEqual(['555666'])
    const marked = ok(markCompleted(all, games, zero.entries, '1975-555666', DATE, 'sess1'))
    expect(unscannedBooks(all, marked.entries)).toEqual([])
  })
})

describe('storage: draft and backward compatibility', () => {
  const store = () => {
    const map = new Map<string, string>()
    return { map, s: { getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v) } }
  }
  it('completed entry round-trips in sales and in the draft', () => {
    const { s } = store()
    const r = ok(markCompleted([nearEnd], games, [], '1975-555666', DATE, 'sess1'))
    saveSales(s, r.entries)
    expect(loadSales(s)).toEqual(r.entries)
    saveDraft(s, { date: DATE, sessionId: 'sess1', entries: r.entries })
    expect(loadDraft(s)).toEqual({ date: DATE, sessionId: 'sess1', entries: r.entries })
  })
  it('story 4 entries without kind still load; bogus kind and zero-sale completed are dropped', () => {
    const { map, s } = store()
    const old = { id: 's0:1975-111222', date: DATE, gameNumber: '1975', serial: '111222',
      lastTicket: 35, currentTicket: 39, sold: 4, priceCents: 500, amountCents: 2000 }
    map.set('storeops.sales.v1', JSON.stringify([old,
      { ...old, id: 'x1', kind: 'book-sale' },
      { ...old, id: 'x2', kind: 'completed', currentTicket: 35, sold: 0, amountCents: 0 }]))
    expect(loadSales(s)).toEqual([old])
  })
})

describe('review fixes: draft, batch dedupe, history guard', () => {
  const store = () => {
    const map = new Map<string, string>()
    return { map, s: { getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v) } }
  }
  const scan: SaleEntry = { id: 's1:1975-111222', kind: 'scan', date: DATE, gameNumber: '1975',
    serial: '111222', lastTicket: 35, currentTicket: 39, sold: 4, priceCents: 500, amountCents: 2000 }
  const final: SaleEntry = { id: 's1:1975-555666', kind: 'completed', date: DATE, gameNumber: '1975',
    serial: '555666', lastTicket: 55, currentTicket: 60, sold: 5, priceCents: 500, amountCents: 2500 }

  it('appendSales dedupes a repeated ID inside one batch, not just against history', () => {
    expect(appendSales([], [scan, scan, { ...scan, sold: 4 }])).toEqual([scan])
    expect(appendSales([scan], [scan, final, final])).toEqual([scan, final])
  })

  it('loadDraft keeps valid entries, drops duplicates/wrong-date/junk, backs up raw', () => {
    const { map, s } = store()
    const raw = JSON.stringify({ date: DATE, sessionId: 's1', entries: [
      scan,
      { ...scan, id: 'other:1975-111222', currentTicket: 41, sold: 6, amountCents: 3000 }, // same book
      { ...final, id: scan.id }, // same ID, different book
      { ...scan, id: 's1:1975-777888', serial: '777888', date: '2026-12-18' }, // not the draft day
      { id: 'junk' },
      final,
    ] })
    map.set('storeops.sales.v1.draft', raw)
    expect(loadDraft(s)).toEqual({ date: DATE, sessionId: 's1', entries: [scan, final] })
    expect(map.get('storeops.sales.v1.draft.backup')).toBe(raw)
  })

  it('loadDraft: unparseable or malformed draft is backed up, clean draft is not', () => {
    const a = store()
    a.map.set('storeops.sales.v1.draft', '{nope')
    expect(loadDraft(a.s)).toBeNull()
    expect(a.map.get('storeops.sales.v1.draft.backup')).toBe('{nope')
    const b = store()
    b.map.set('storeops.sales.v1.draft', JSON.stringify({ date: 'junk', sessionId: 's1', entries: [scan] }))
    expect(loadDraft(b.s)).toBeNull()
    expect(b.map.has('storeops.sales.v1.draft.backup')).toBe(true)
    const c = store()
    saveDraft(c.s, { date: DATE, sessionId: 's1', entries: [scan] })
    expect(loadDraft(c.s)).toEqual({ date: DATE, sessionId: 's1', entries: [scan] })
    expect(c.map.has('storeops.sales.v1.draft.backup')).toBe(false)
    // every entry discarded: no draft to restore, but the raw is kept
    const d = store()
    d.map.set('storeops.sales.v1.draft', JSON.stringify({ date: DATE, sessionId: 's1', entries: [{ id: 'x' }] }))
    expect(loadDraft(d.s)).toBeNull()
    expect(d.map.has('storeops.sales.v1.draft.backup')).toBe(true)
  })

  it('historyConflict: identical retry passes, same ID with different numbers aborts', () => {
    expect(historyConflict([scan], [scan])).toBeNull()
    // a story 4 record without kind is the same scan, not a conflict
    const old = { ...scan, kind: undefined }
    expect(historyConflict([old], [scan])).toBeNull()
    expect(historyConflict([scan], [{ ...scan, currentTicket: 41, sold: 6, amountCents: 3000 }]))
      .toMatch(/different numbers/i)
  })

  it('historyConflict: second final sale and overlapping tickets abort; adjacent passes', () => {
    // non-overlapping, but the book was already completed once
    expect(historyConflict([final],
      [{ ...final, id: 's2:1975-555666', lastTicket: 60, currentTicket: 70, sold: 10, amountCents: 5000 }]))
      .toMatch(/already has a completed final sale/i)
    expect(historyConflict([scan], [{ ...scan, id: 's2:1975-111222' }])).toMatch(/overlaps/i)
    expect(historyConflict([scan],
      [{ ...scan, id: 's2:1975-111222', lastTicket: 38, currentTicket: 42 }])).toMatch(/overlaps/i)
    // yesterday ended at 39, today begins at 39: the normal sequence
    expect(historyConflict([scan],
      [{ ...scan, id: 's2:1975-111222', lastTicket: 39, currentTicket: 42, sold: 3, amountCents: 1500 }]))
      .toBeNull()
    // a zero-sale scan sells no tickets, so it overlaps nothing
    expect(historyConflict([scan],
      [{ ...scan, id: 's2:1975-111222', lastTicket: 39, currentTicket: 39, sold: 0, amountCents: 0 }]))
      .toBeNull()
    // a different book of the same game is never a conflict
    expect(historyConflict([scan], [final])).toBeNull()
  })

  it('unreal date wording covers counting, not only scanning', () => {
    expect(msg(markCompleted([nearEnd], games, [], '1975-555666', ''))).toMatch(/real date before counting/i)
  })
})
