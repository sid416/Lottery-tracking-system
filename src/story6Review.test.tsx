import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from './App'
import { loadBooks, localToday, saveBooks, type Book } from './books'
import {
  appendCloseFresh, closeDay, closeSnapshot, damagedDataError, loadCloses, saveCloses,
  unresolvedBooks, type DayClose, type DayCloseInput,
} from './close'
import { saveGames, type Game } from './games'
import { markCompleted, saveDraft, saveSales, scanSale, type SaleEntry } from './sales'

const D = '2026-12-18'
const active = (serial: string, extra: Partial<Book> = {}): Book => ({
  gameNumber: '1975', serial, status: 'active', receivedDate: '2026-12-01', receivedTicket: 0,
  location: { kind: 'green', slot: 7 }, activatedDate: '2026-12-10', startingTicket: 0,
  currentTicket: 39, ...extra,
})
const sale = (serial: string, extra: Partial<SaleEntry> = {}): SaleEntry => ({
  id: `s1:1975-${serial}`, kind: 'scan', date: D, gameNumber: '1975', serial,
  lastTicket: 35, currentTicket: 39, sold: 4, priceCents: 500, amountCents: 2000, ...extra,
})
const done = (serial: string, extra: Partial<Book> = {}): Book =>
  ({ ...active(serial, extra), status: 'completed', location: undefined, currentTicket: 60 })
const final = (serial: string, date: string): SaleEntry =>
  sale(serial, { id: `f:1975-${serial}`, kind: 'completed', date, lastTicket: 55, currentTicket: 60, sold: 5, amountCents: 2500 })
const books: Book[] = [active('111222'), done('999000')]
const sales: SaleEntry[] = [sale('111222'), final('999000', D)]
const input = (extra: Partial<DayCloseInput> = {}): DayCloseInput => ({
  date: D, onlineSales: '100', onlineCancels: '5', onlinePayouts: '30', instantPayouts: '10', ...extra,
})
const run = (extra: Partial<Parameters<typeof closeDay>[0]> = {}) =>
  closeDay({ books, sales, closes: [], draft: null, input: input(), today: '2026-12-19', ...extra })
const msg = (r: ReturnType<typeof closeDay>) =>
  ('errors' in r ? r.errors : 'warnings' in r ? r.warnings : []).join(' ')

describe('completed after D: explicit warning, never silent, never permanent', () => {
  it('warns naming book and final sale date; confirm closes without its money', () => {
    const late = [sale('111222'), final('999000', '2026-12-19')]
    const r = run({ sales: late })
    expect('close' in r).toBe(false)
    expect(msg(r)).toMatch(/1975-999000.*no sale record dated 2026-12-18.*completed on 2026-12-19/i)
    expect(run({ sales: late, confirmed: true })).toMatchObject({ close: { instantSalesCents: 2000 } })
  })
  it('completed before D, a D record, or activated after D are resolved', () => {
    expect('close' in run({ sales: [sale('111222'), final('999000', '2026-12-17')] })).toBe(true)
    expect('close' in run({ sales: [...sales, final('999000', '2026-12-19')] })).toBe(true)
    expect('close' in run({ books: [active('111222'), done('999000', { activatedDate: '2026-12-19' })],
      sales: [sale('111222')] })).toBe(true)
  })
  it('completed with no (or two) final sales in history blocks as damaged', () => {
    expect(msg(run({ sales: [sale('111222')] }))).toMatch(/1975-999000.*damaged/i)
    expect(msg(run({ sales: [sale('111222'), final('999000', '2026-12-19'),
      { ...final('999000', '2026-12-17'), id: 'f2' }] }))).toMatch(/damaged/i)
  })
  it('invalid activatedDate is must-account, like a missing one', () => {
    expect(unresolvedBooks([active('111222', { activatedDate: '2026-02-30' })], [], D)).toHaveLength(1)
  })
})

describe('channel warnings, caps, day history', () => {
  it('instant payouts over instant sales warn even with a positive net', () => {
    const r = run({ input: input({ onlineSales: '500', onlineCancels: '0', onlinePayouts: '0', instantPayouts: '50' }) })
    expect(msg(r)).toMatch(/instant payouts \(\$50\.00\) exceed instant sales \(\$45\.00\)/i)
    expect(msg(r)).not.toMatch(/negative/i)
  })
  it('online payouts plus cancels over online sales warn', () => {
    const r = run({ input: input({ onlineCancels: '40', onlinePayouts: '70', instantPayouts: '0' }) })
    expect(msg(r)).toMatch(/online payouts plus cancels \(\$110\.00\) exceed online sales/i)
  })
  it('cap error names $1,000,000; implausible derived instant and stored closes rejected', () => {
    expect(msg(run({ input: input({ onlineSales: '1000000.01' }) }))).toContain('$1,000,000')
    const huge = sale('111222', { priceCents: 30_000_000, amountCents: 120_000_000 })
    expect(msg(run({ books: [active('111222')], sales: [huge] }))).toMatch(/implausible.*\$1,000,000/i)
    const map = new Map([['storeops.closes.v1', JSON.stringify([
      { date: D, instantSalesCents: 100_000_001, instantTickets: 4, onlineSalesCents: 0,
        onlineCancelsCents: 0, onlinePayoutsCents: 0, instantPayoutsCents: 0, netCents: 100_000_001 }])]])
    expect(loadCloses({ getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) })).toEqual([])
  })
  it('unknown book, differing duplicate ID, overlapping ranges block; identical retry counts once', () => {
    expect(msg(run({ sales: [...sales, sale('000001')] }))).toMatch(/unknown book 1975-000001/i)
    expect(msg(run({ sales: [...sales, sale('111222', { lastTicket: 39, currentTicket: 41, sold: 2, amountCents: 1000 })] })))
      .toMatch(/different numbers/i)
    expect(msg(run({ sales: [...sales, sale('111222', { id: 's2', lastTicket: 37, currentTicket: 41 })] })))
      .toMatch(/overlap/i)
    expect(run({ sales: [...sales, sales[0]] })).toMatchObject({ close: { instantSalesCents: 4500 } })
  })
})

describe('snapshot binding and fresh close save', () => {
  it('snapshot changes with amounts, instant figures, or unresolved keys', () => {
    const base = closeSnapshot(books, sales, [], input())
    expect(closeSnapshot(books, sales, [], input())).toBe(base)
    expect(closeSnapshot(books, sales, [], input({ onlineSales: '101' }))).not.toBe(base)
    expect(closeSnapshot(books, [...sales, sale('111222', { id: 's3', lastTicket: 39, currentTicket: 41, sold: 2, amountCents: 1000 })], [], input())).not.toBe(base)
    expect(closeSnapshot([...books, active('555666')], sales, [], input())).not.toBe(base)
    // even a zero-sale resolve changes it
    expect(closeSnapshot([...books, active('555666')],
      [...sales, sale('555666', { sold: 0, amountCents: 0, currentTicket: 35 })], [], input())).not.toBe(base)
  })
  it('appendCloseFresh aborts if closes changed, saves if not, reports storage failure', () => {
    const map = new Map<string, string>()
    const s = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) }
    const close = (run() as { close: DayClose }).close
    saveCloses(s, [{ ...close, date: '2026-12-17' }]) // another tab
    expect(appendCloseFresh(s, [], close)).toMatchObject({ error: expect.stringMatching(/changed in another tab/i) })
    expect(loadCloses(s)).toHaveLength(1)
    expect(appendCloseFresh(s, loadCloses(s), close)).toMatchObject({ closes: expect.any(Array) })
    expect(appendCloseFresh({ getItem: () => null, setItem: () => { throw new Error('full') } }, [], close))
      .toMatchObject({ error: expect.stringMatching(/could not save/i) })
  })
})

describe('corruption fails closed; backups not suppressed', () => {
  const store = () => {
    const map = new Map<string, string>()
    return { map, s: { getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v) } }
  }
  it('clean or absent storage is fine', () => {
    const { s } = store()
    expect(damagedDataError(s)).toBeNull()
    saveSales(s, sales); saveBooks(s, books); saveDraft(s, null)
    expect(damagedDataError(s)).toBeNull()
  })
  it('unparseable, non-array, dropped records, and dropped draft rows are all named', () => {
    const a = store(); a.map.set('storeops.sales.v1', '{nope')
    expect(damagedDataError(a.s)).toMatch(/damaged \(sales:/i)
    const b = store(); b.map.set('storeops.books.v1', '{"x":1}')
    expect(damagedDataError(b.s)).toMatch(/damaged \(books:/i)
    const c = store(); c.map.set('storeops.closes.v1', JSON.stringify([{ junk: 1 }]))
    expect(damagedDataError(c.s)).toMatch(/damaged \(closes:/i)
    const d = store()
    d.map.set('storeops.sales.v1.draft', JSON.stringify({ date: D, sessionId: 's1',
      entries: [sale('111222'), { junk: 1 }] }))
    expect(damagedDataError(d.s)).toMatch(/damaged \(sales draft:/i)
    const e = store(); e.map.set('storeops.sales.v1', JSON.stringify([sale('111222'), { junk: 1 }]))
    expect(damagedDataError(e.s)).toMatch(/damaged \(sales:/i)
  })
  it('a second, different damaged raw is kept in .backup.latest', () => {
    const { map, s } = store()
    map.set('storeops.closes.v1', '{first'); loadCloses(s)
    map.set('storeops.closes.v1', '{second'); loadCloses(s)
    expect(map.get('storeops.closes.v1.backup')).toBe('{first')
    expect(map.get('storeops.closes.v1.backup.latest')).toBe('{second')
  })
})

describe('sale date rules (domain)', () => {
  const games: Game[] = [{ number: '1975', name: 'Sample', priceCents: 500, ticketsPerBook: 60 }]
  const book = active('111222', { currentTicket: 35 })
  const err = (r: ReturnType<typeof scanSale>) => ('errors' in r ? r.errors.join(' ') : '')
  it('future, pre-activation, and before latest history rejected; same day fine', () => {
    const ctx = { today: '2026-12-19', history: [sale('111222', { sold: 0, amountCents: 0, currentTicket: 35 })] }
    expect(err(scanSale([book], games, [], '1975-111222-039', '2026-12-20', 's', ctx))).toMatch(/future/i)
    expect(err(scanSale([book], games, [], '1975-111222-039', '2026-12-09', 's', ctx))).toMatch(/before.*activated \(2026-12-10\)/i)
    expect(err(scanSale([book], games, [], '1975-111222-039', '2026-12-17', 's', ctx))).toMatch(/latest sale record \(2026-12-18\)/i)
    expect('errors' in scanSale([book], games, [], '1975-111222-039', D, 's', ctx)).toBe(false)
    expect(err(markCompleted([book], games, [], '1975-111222', '2026-12-20', 's', ctx))).toMatch(/future/i)
  })
})

// --- UI ---
const scan111 = sale('111222')
const zero555 = sale('555666', { id: 's2:1975-555666', lastTicket: 55, currentTicket: 55, sold: 0, amountCents: 0 })
beforeEach(() => {
  localStorage.clear()
  saveGames(localStorage, [{ number: '1975', name: 'Sample Crossword', priceCents: 500, ticketsPerBook: 60 }])
  saveBooks(localStorage, [active('111222'),
    active('555666', { location: { kind: 'green', slot: 8 }, currentTicket: 55 }),
    { gameNumber: '1975', serial: '333444', status: 'inventory', receivedDate: '2026-12-01', receivedTicket: 0 }])
  saveSales(localStorage, [scan111, zero555])
})
type User = ReturnType<typeof userEvent.setup>
const setDate = (date: string) => fireEvent.change(screen.getByLabelText('Date'), { target: { value: date } })
async function open(user: User, view: RegExp, date?: string) {
  render(<App />)
  await user.click(screen.getByRole('button', { name: view }))
  if (date) setDate(date)
}

describe('review fixes UI', () => {
  it('warning confirmation is bound to the snapshot: changed instant aborts, reviewed retry closes', async () => {
    const user = userEvent.setup()
    await open(user, /day close/i, D)
    await user.clear(screen.getByLabelText(/instant payouts/i))
    await user.type(screen.getByLabelText(/instant payouts/i), '100')
    await user.click(screen.getByRole('button', { name: /^close day$/i }))
    expect(screen.getByText(/instant payouts \(\$100\.00\) exceed instant sales/i)).toBeInTheDocument()
    // another tab adds $10 to the day after the warnings were shown
    saveSales(localStorage, [scan111, zero555,
      sale('111222', { id: 's3', lastTicket: 39, currentTicket: 41, sold: 2, amountCents: 1000 })])
    await user.click(screen.getByRole('button', { name: /confirm close with warnings/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/figures changed.*nothing was closed/i)
    expect(loadCloses(localStorage)).toEqual([])
    expect(screen.getByText(/instant sales: \$30\.00/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^close day$/i }))
    await user.click(screen.getByRole('button', { name: /confirm close with warnings/i }))
    expect(loadCloses(localStorage)).toMatchObject([{ instantSalesCents: 3000, netCents: -7000 }])
  })

  it('completed after D warns in the UI and closes only on confirm; amounts reset on date change', async () => {
    const user = userEvent.setup()
    saveBooks(localStorage, loadBooks(localStorage).map((b) => b.serial === '555666'
      ? { ...b, status: 'completed' as const, location: undefined, currentTicket: 60 } : b))
    saveSales(localStorage, [scan111, final('555666', '2026-12-19')])
    await open(user, /day close/i, D)
    await user.clear(screen.getByLabelText(/online sales/i))
    await user.type(screen.getByLabelText(/online sales/i), '100')
    setDate('2026-12-17')
    expect(screen.getByLabelText(/online sales/i)).toHaveValue('0.00')
    setDate(D)
    await user.click(screen.getByRole('button', { name: /^close day$/i }))
    expect(screen.getByText(/1975-555666.*completed on 2026-12-19/i)).toBeInTheDocument()
    expect(loadCloses(localStorage)).toEqual([])
    await user.click(screen.getByRole('button', { name: /confirm close with warnings/i }))
    expect(loadCloses(localStorage)).toMatchObject([{ date: D, instantSalesCents: 2000 }])
  })

  it('damaged sales storage blocks the close visibly', async () => {
    const user = userEvent.setup()
    localStorage.setItem('storeops.sales.v1', JSON.stringify([scan111, zero555, { junk: 1 }]))
    await open(user, /day close/i, D)
    await user.click(screen.getByRole('button', { name: /^close day$/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/damaged \(sales:.*nothing was saved or closed/i)
    expect(loadCloses(localStorage)).toEqual([])
  })

  it('damaged storage blocks sales submit and the raw data is not overwritten', async () => {
    const user = userEvent.setup()
    saveBooks(localStorage, loadBooks(localStorage).map((b) =>
      b.serial === '111222' ? { ...b, currentTicket: 35 } : b))
    saveDraft(localStorage, { date: D, sessionId: 's1', entries: [scan111] })
    const raw = JSON.stringify([{ junk: 1 }])
    localStorage.setItem('storeops.sales.v1', raw)
    await open(user, /sales/i)
    expect(screen.getByRole('alert')).toHaveTextContent(/damaged/i)
    await user.click(screen.getByRole('button', { name: /submit anyway/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/damaged/i)
    expect(localStorage.getItem('storeops.sales.v1')).toBe(raw)
    expect(loadBooks(localStorage)[0].currentTicket).toBe(35)
  })

  it('sale dates: future and pre-activation rejected at entry', async () => {
    const user = userEvent.setup()
    saveSales(localStorage, [])
    await open(user, /sales/i, '2999-01-01')
    await user.type(screen.getByLabelText(/ticket barcode/i), '1975-111222-040{enter}')
    expect(screen.getByRole('alert')).toHaveTextContent(/future/i)
    setDate('2026-12-01')
    await user.clear(screen.getByLabelText(/ticket barcode/i))
    await user.type(screen.getByLabelText(/ticket barcode/i), '1975-111222-040{enter}')
    expect(screen.getByRole('alert')).toHaveTextContent(/before.*activated/i)
    expect(screen.getByText(/register total: \$0\.00/i)).toBeInTheDocument()
  })

  it('a draft backdated before the book latest record cannot submit', async () => {
    const user = userEvent.setup()
    saveBooks(localStorage, loadBooks(localStorage).map((b) =>
      b.serial === '111222' ? { ...b, currentTicket: 35 } : b))
    saveSales(localStorage, [sale('111222', { id: 'later', date: '2026-12-19', sold: 0, amountCents: 0, currentTicket: 35 })])
    saveDraft(localStorage, { date: D, sessionId: 's1', entries: [scan111] })
    await open(user, /sales/i)
    await user.click(screen.getByRole('button', { name: /submit anyway/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/latest sale record \(2026-12-19\).*nothing was submitted/i)
    expect(loadBooks(localStorage)[0].currentTicket).toBe(35)
  })

  it('no book can be put on sale when today is closed', async () => {
    const user = userEvent.setup()
    saveCloses(localStorage, [{ date: localToday(), instantSalesCents: 0, instantTickets: 0,
      onlineSalesCents: 0, onlineCancelsCents: 0, onlinePayoutsCents: 0,
      instantPayoutsCents: 0, netCents: 0 }])
    await open(user, /books/i)
    await user.selectOptions(screen.getByLabelText(/book to activate/i), '1975-333444')
    await user.type(screen.getByLabelText(/slot/i), '1')
    await user.click(screen.getByRole('button', { name: /put on sale/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/closed and locked.*no book can be put on sale/i)
    expect(loadBooks(localStorage).find((b) => b.serial === '333444')?.status).toBe('inventory')
  })
})
