import { describe, expect, it } from 'vitest'
import type { Book } from './books'
import {
  appendClose, closeDay, instantTotal, isClosed, loadCloses, saveCloses, unresolvedBooks,
  type DayClose, type DayCloseInput,
} from './close'
import { parseAmountToCents, parsePriceToCents } from './games'
import type { SaleEntry, SalesDraft } from './sales'

const D = '2026-12-18'
const TODAY = '2026-12-19'
const active = (serial: string, extra: Partial<Book> = {}): Book => ({
  gameNumber: '1975', serial, status: 'active', receivedDate: '2026-12-01', receivedTicket: 0,
  location: { kind: 'green', slot: 7 }, activatedDate: '2026-12-10', startingTicket: 0,
  currentTicket: 39, ...extra,
})
const sale = (serial: string, extra: Partial<SaleEntry> = {}): SaleEntry => ({
  id: `s1:1975-${serial}`, kind: 'scan', date: D, gameNumber: '1975', serial,
  lastTicket: 35, currentTicket: 39, sold: 4, priceCents: 500, amountCents: 2000, ...extra,
})
// 111222 scanned $20 on D; 999000 completed on D with a $25 final sale.
const books: Book[] = [active('111222'),
  { ...active('999000'), status: 'completed', location: undefined, currentTicket: 60 }]
const sales: SaleEntry[] = [sale('111222'),
  sale('999000', { kind: 'completed', lastTicket: 55, currentTicket: 60, sold: 5, amountCents: 2500 })]
const input = (extra: Partial<DayCloseInput> = {}): DayCloseInput => ({
  date: D, onlineSales: '100', onlineCancels: '5', onlinePayouts: '30', instantPayouts: '10', ...extra,
})
const run = (extra: Partial<Parameters<typeof closeDay>[0]> = {}) =>
  closeDay({ books, sales, closes: [], draft: null, input: input(), today: TODAY, ...extra })
const msg = (r: ReturnType<typeof closeDay>) => ('errors' in r ? r.errors.join(' ') : '')

describe('unresolved that day, exactly', () => {
  it('zero-sale and earlier-shift records resolve; older/future do not', () => {
    const all = [active('111222'), active('222333'), active('333444'), active('444555')]
    const history = [
      sale('111222', { currentTicket: 35, sold: 0, amountCents: 0 }), // zero-sale on D
      sale('222333', { id: 'morning-shift:1975-222333' }), // earlier shift on D
      sale('333444', { date: '2026-12-17' }), // only an older record
      sale('444555', { date: '2026-12-19' }), // only a future-dated record
    ]
    expect(unresolvedBooks(all, history, D).map((b) => b.serial)).toEqual(['333444', '444555'])
  })
  it('activated that day blocks; activated after, inventory, completed do not', () => {
    const all = [
      active('111222', { activatedDate: D }),
      active('222333', { activatedDate: '2026-12-19' }), // not on sale on D
      { ...active('333444'), status: 'inventory' as const, location: undefined },
      { ...active('444555'), status: 'completed' as const, location: undefined }, // completed, no D record
      active('555666', { activatedDate: undefined }), // missing date is no excuse
    ]
    expect(unresolvedBooks(all, [], D).map((b) => b.serial)).toEqual(['111222', '555666'])
    // a book completed that day is resolved by its final sale and not active
    expect(unresolvedBooks(books, sales, D)).toEqual([])
  })
  it('unresolved books are named and block the close, no submit-anyway', () => {
    const r = run({ books: [...books, active('555666')], confirmed: true })
    expect(msg(r)).toMatch(/unresolved/i)
    expect(msg(r)).toContain('1975-555666')
    expect('close' in r).toBe(false)
  })
})

describe('figures: derived instant total and net', () => {
  it('instant total comes from history dated D only, duplicate IDs once', () => {
    expect(instantTotal([...sales, sales[0], sale('111222', { id: 'old', date: '2026-12-17' })], D))
      .toEqual({ tickets: 9, cents: 4500 })
    expect(instantTotal(sales, '2026-12-17')).toEqual({ tickets: 0, cents: 0 })
  })
  it('net = instant + online sales - cancels - online payouts - instant payouts', () => {
    // $45 + $100 - $5 - $30 - $10 = $100, integer cents, instant snapshotted
    expect(run()).toEqual({ close: { date: D, instantSalesCents: 4500, instantTickets: 9,
      onlineSalesCents: 10000, onlineCancelsCents: 500, onlinePayoutsCents: 3000,
      instantPayoutsCents: 1000, netCents: 10000 } })
  })
  it('cents survive exactly: 10.10 + 0.02 style inputs, zero amounts allowed', () => {
    expect(run({ input: input({ onlineSales: '10.10', onlineCancels: '0.02',
      onlinePayouts: '0', instantPayouts: '0.00' }) }))
      .toMatchObject({ close: { onlineSalesCents: 1010, onlineCancelsCents: 2, netCents: 5508 } })
    expect(run({ input: input({ onlineSales: '0', onlineCancels: '0', onlinePayouts: '0', instantPayouts: '0' }) }))
      .toMatchObject({ close: { netCents: 4500 } })
  })
  it('shared parser: amounts allow zero, prices still do not', () => {
    expect(parseAmountToCents('0.00')).toBe(0)
    expect(parseAmountToCents(' 12.3 ')).toBe(1230)
    for (const bad of ['-1', '1.234', 'abc', '', '1,000', '1.', '.5', '$5'])
      expect(parseAmountToCents(bad)).toBeNull()
    expect(parsePriceToCents('0')).toBeNull()
    expect(parsePriceToCents('5.00')).toBe(500)
  })
  it('negative, malformed, >2 decimals, empty, and huge amounts are rejected per field', () => {
    for (const bad of ['-5', 'junk', '1.234', '', '1000000.01', '99999999999999999999'])
      expect(msg(run({ input: input({ onlineSales: bad }) }))).toMatch(/online sales/i)
    expect(msg(run({ input: input({ onlineCancels: '-1' }) }))).toMatch(/online cancels/i)
    expect(msg(run({ input: input({ onlinePayouts: 'x' }) }))).toMatch(/online payouts/i)
    expect(msg(run({ input: input({ instantPayouts: '1.999' }) }))).toMatch(/instant payouts/i)
  })
})

describe('warnings need explicit confirmation, never silent', () => {
  it('cancels exceeding online sales warn (earlier tickets), then confirm closes', () => {
    const args = { input: input({ onlineSales: '10', onlineCancels: '20', onlinePayouts: '0', instantPayouts: '0' }) }
    const r = run(args)
    expect('warnings' in r && r.warnings.join(' ')).toMatch(/cancels.*exceed/i)
    expect('close' in r).toBe(false)
    expect(run({ ...args, confirmed: true })).toMatchObject({ close: { netCents: 3500 } })
  })
  it('a legit negative net (big winner) warns with the amount, then confirm closes', () => {
    const args = { input: input({ instantPayouts: '500' }) }
    const r = run(args)
    expect('warnings' in r && r.warnings.join(' ')).toMatch(/negative.*-\$390\.00/i)
    expect(run({ ...args, confirmed: true })).toMatchObject({ close: { netCents: -39000 } })
  })
  it('errors outrank warnings: unresolved plus negative net still just blocks', () => {
    const r = run({ books: [...books, active('555666')], input: input({ instantPayouts: '500' }) })
    expect(msg(r)).toMatch(/unresolved/i)
    expect('warnings' in r).toBe(false)
  })
})

describe('date, draft, and lock rules', () => {
  it('future and unreal dates rejected; today and past dates close', () => {
    expect(msg(run({ input: input({ date: '2026-12-20' }) }))).toMatch(/future/i)
    for (const d of ['', '2026-02-30', 'junk'])
      expect('errors' in run({ input: input({ date: d }) })).toBe(true)
    expect('close' in run({ today: D })).toBe(true)
  })
  it('a draft dated D blocks; a draft dated another day does not', () => {
    const draft: SalesDraft = { date: D, sessionId: 's2', entries: [sale('111222', { id: 's2:1975-111222' })] }
    expect(msg(run({ draft }))).toMatch(/unsubmitted|draft/i)
    expect('close' in run({ draft: { ...draft, date: '2026-12-19' } })).toBe(true)
  })
  it('duplicate close rejected as locked; isClosed and appendClose keep the first', () => {
    const first = (run() as { close: DayClose }).close
    expect(msg(run({ closes: [first] }))).toMatch(/already closed.*locked/i)
    expect(isClosed([first], D)).toBe(true)
    expect(isClosed([first], '2026-12-19')).toBe(false)
    expect(appendClose([first], { ...first, netCents: 1 })).toEqual([first])
    expect(appendClose([], first)).toEqual([first])
  })
})

describe('closes repository', () => {
  const store = () => {
    const map = new Map<string, string>()
    return { map, s: { getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v) } }
  }
  const good = (run() as { close: DayClose }).close
  it('round-trips; corrupt data is backed up, not lost', () => {
    const { map, s } = store()
    expect(loadCloses(s)).toEqual([])
    expect(saveCloses(s, [good])).toBe(true)
    expect(loadCloses(s)).toEqual([good])
    map.set('storeops.closes.v1', '{not json')
    expect(loadCloses(s)).toEqual([])
    expect(map.get('storeops.closes.v1.backup')).toBe('{not json')
    map.set('storeops.closes.v1', '{"nope":1}')
    expect(loadCloses(s)).toEqual([])
  })
  it('drops net mismatches, negatives, floats, unreal dates, later duplicates; backs up raw', () => {
    const { map, s } = store()
    const raw = JSON.stringify([good,
      { ...good, onlineSalesCents: 1 }, // same date, later duplicate
      { ...good, date: '2026-12-17', netCents: 999 }, // net != formula
      { ...good, date: '2026-12-16', onlineCancelsCents: -5, netCents: 10505 },
      { ...good, date: '2026-12-15', netCents: 10000.5 },
      { ...good, date: '2026-02-30' },
      'junk'])
    map.set('storeops.closes.v1', raw)
    expect(loadCloses(s)).toEqual([good])
    expect(map.get('storeops.closes.v1.backup')).toBe(raw)
  })
  it('a confirmed negative-net close is a valid stored record; storage failure is false', () => {
    const { s } = store()
    const negative = { ...good, instantPayoutsCents: 50000, netCents: -39000 }
    saveCloses(s, [negative])
    expect(loadCloses(s)).toEqual([negative])
    expect(saveCloses({ getItem: () => null, setItem: () => { throw new Error('full') } }, [good])).toBe(false)
    expect(loadCloses({ getItem: () => { throw new Error('no') }, setItem: () => {} })).toEqual([])
  })
})
