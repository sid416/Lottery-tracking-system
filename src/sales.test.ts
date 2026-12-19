import { describe, expect, it } from 'vitest'
import type { Book } from './books'
import type { Game } from './games'
import { commitSales, loadSales, recordSale, saveSales, scanSale, sessionTotal, unscannedBooks, type SaleEntry } from './sales'

const DATE = '2026-12-19'
const games: Game[] = [{ number: '1975', name: 'Sample Crossword', priceCents: 500, ticketsPerBook: 60 }]
const active: Book = { gameNumber: '1975', serial: '111222', status: 'active', receivedDate: DATE,
  receivedTicket: 0, location: { kind: 'green', slot: 7 }, activatedDate: DATE, startingTicket: 0, currentTicket: 35 }
const inv: Book = { gameNumber: '1975', serial: '333444', status: 'inventory', receivedDate: DATE, receivedTicket: 0 }
const msg = (r: ReturnType<typeof scanSale>) => ('errors' in r ? r.errors.join(' ') : '')

describe('scanSale', () => {
  it("Sid's worked example: 35 -> 39 on $5 = 4 tickets = $20", () => {
    const r = scanSale([active], games, [], '01975-111222-039', DATE)
    expect(r).toMatchObject({ updated: false, entry: { lastTicket: 35, currentTicket: 39,
      sold: 4, priceCents: 500, amountCents: 2000, date: DATE } })
  })
  it('zero sales day is valid', () => {
    expect(scanSale([active], games, [], '1975-111222-035', DATE))
      .toMatchObject({ entry: { sold: 0, amountCents: 0 } })
  })
  it('rejects lower than yesterday, beyond ending, unknown, not active, malformed', () => {
    expect(msg(scanSale([active], games, [], '1975-111222-034', DATE))).toMatch(/lower|yesterday|negative/i)
    expect(msg(scanSale([active], games, [], '1975-111222-060', DATE))).toMatch(/ticket|exist|completed/i)
    expect(msg(scanSale([active], games, [], '1975-999999-001', DATE))).toMatch(/unknown/i)
    expect(msg(scanSale([inv], games, [], '1975-333444-001', DATE))).toMatch(/not active|inventory/i)
    expect(msg(scanSale([active], games, [], 'junk', DATE))).toMatch(/barcode/i)
    expect(msg(scanSale([active], [], [], '1975-111222-039', DATE))).toMatch(/game/i)
  })
  it('re-scan in same session updates, never double-counts', () => {
    const first = scanSale([active], games, [], '1975-111222-039', DATE) as { entries: SaleEntry[] }
    const second = scanSale([active], games, first.entries, '1975-111222-041', DATE)
    expect(second).toMatchObject({ updated: true, entry: { sold: 6, amountCents: 3000 } })
    expect((second as { entries: SaleEntry[] }).entries).toHaveLength(1)
    // correcting downward within the session is fine, below yesterday is not
    expect('errors' in scanSale([active], games, first.entries, '1975-111222-034', DATE)).toBe(true)
  })
  it('manual record fallback validates the same way', () => {
    expect(recordSale([active], games, [], '1975-111222', '39', DATE)).toMatchObject({ entry: { sold: 4 } })
    for (const bad of ['', 'abc', '3.5', '-1', '60', '34'])
      expect('errors' in recordSale([active], games, [], '1975-111222', bad, DATE)).toBe(true)
  })
})

describe('session, commit, unscanned seam', () => {
  it('totals in integer cents; commit advances books; unscanned listed', () => {
    const other: Book = { ...active, serial: '555666', location: { kind: 'green', slot: 8 }, currentTicket: 10 }
    const r = scanSale([active, other], games, [], '1975-111222-039', DATE) as { entries: SaleEntry[] }
    expect(sessionTotal(r.entries)).toEqual({ tickets: 4, cents: 2000 })
    expect(sessionTotal([])).toEqual({ tickets: 0, cents: 0 })
    const books = commitSales([active, other], r.entries)
    expect(books[0].currentTicket).toBe(39)
    expect(books[1].currentTicket).toBe(10)
    expect(unscannedBooks([active, other, inv], r.entries).map((b) => b.serial)).toEqual(['555666'])
  })
  it('sales records round-trip and survive corruption', () => {
    const map = new Map<string, string>()
    const s = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) }
    expect(loadSales(s)).toEqual([])
    const r = scanSale([active], games, [], '1975-111222-039', DATE) as { entries: SaleEntry[] }
    saveSales(s, r.entries)
    expect(loadSales(s)).toEqual(r.entries)
    const key = [...map.keys()][0]
    map.set(key, '{bad')
    expect(loadSales(s)).toEqual([])
    expect(map.get(key + '.backup')).toBe('{bad')
    map.set(key, JSON.stringify([{ date: 1 }, { ...r.entries[0], amountCents: 999999 }]))
    expect(loadSales(s)).toEqual([]) // amount must equal sold x price
    const broken = { getItem: () => { throw new Error('x') }, setItem: () => { throw new Error('x') } }
    expect(loadSales(broken)).toEqual([])
    expect(saveSales(broken, r.entries)).toBe(false)
  })
})

import { appendSales, loadDraft, saveDraft } from './sales'
describe('review fixes: money integrity', () => {
  it('empty or impossible date is rejected before any entry exists', () => {
    for (const d of ['', '2026-99-99', '2026-02-30', 'junk'])
      expect('errors' in scanSale([active], games, [], '1975-111222-039', d)).toBe(true)
  })
  it('retried submit append is idempotent', () => {
    const r = scanSale([active], games, [], '1975-111222-039', DATE, 'sess1') as { entries: SaleEntry[] }
    expect(appendSales(appendSales([], r.entries), r.entries)).toHaveLength(1)
  })
  it('draft session round-trips', () => {
    const map = new Map<string, string>()
    const s = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) }
    const r = scanSale([active], games, [], '1975-111222-039', DATE, 'sess1') as { entries: SaleEntry[] }
    saveDraft(s, { date: DATE, sessionId: 'sess1', entries: r.entries })
    expect(loadDraft(s)).toEqual({ date: DATE, sessionId: 'sess1', entries: r.entries })
    saveDraft(s, null)
    expect(loadDraft(s)).toBeNull()
  })
})
