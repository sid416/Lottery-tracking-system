import { describe, expect, it } from 'vitest'
import { activateBook, loadBooks, saveBooks, type Book } from './books'
import {
  confirmBookSale, loadBookSaleData, quoteBookSale, quoteBookSaleFind, quoteBookSaleScan,
  searchActiveBooks, type BookSaleData, type BookSaleQuote,
} from './bookSale'
import { closeDay, damagedDataError, saveCloses, type DayClose } from './close'
import { loadGames, saveGames, type Game, type StorageLike } from './games'
import {
  commitSales, historyConflict, loadDraft, loadSales, saveDraft, saveSales, type SaleEntry,
} from './sales'

const D = '2026-12-18'
const TODAY = '2026-12-19'
const games: Game[] = [
  { number: '1975', name: 'Sample Crossword', priceCents: 500, ticketsPerBook: 60 },
  { number: '2000', name: 'Sample Millions', priceCents: 1000, ticketsPerBook: 30 },
]
const active = (serial: string, extra: Partial<Book> = {}): Book => ({
  gameNumber: '1975', serial, status: 'active', receivedDate: '2026-12-01', receivedTicket: 0,
  location: { kind: 'green', slot: 7 }, activatedDate: '2026-12-10', startingTicket: 0,
  currentTicket: 39, ...extra,
})
const book111 = active('111222')
const book555 = active('555666', { location: { kind: 'green', slot: 8 }, currentTicket: 55 })
const inventory: Book = { gameNumber: '1975', serial: '333444', status: 'inventory',
  receivedDate: '2026-12-01', receivedTicket: 0 }
const completed: Book = { ...active('999000'), status: 'completed', location: undefined, currentTicket: 60 }
const sale = (serial: string, extra: Partial<SaleEntry> = {}): SaleEntry => ({
  id: `s1:1975-${serial}`, kind: 'scan', date: '2026-12-17', gameNumber: '1975', serial,
  lastTicket: 35, currentTicket: 39, sold: 4, priceCents: 500, amountCents: 2000, ...extra,
})
const scan111 = sale('111222')
const data = (extra: Partial<BookSaleData> = {}): BookSaleData => ({
  books: [book111, book555, inventory, completed], games, sales: [scan111],
  closes: [], draft: null, ...extra,
})
const closedD: DayClose = { date: D, instantSalesCents: 0, instantTickets: 0,
  onlineSalesCents: 0, onlineCancelsCents: 0, onlinePayoutsCents: 0,
  instantPayoutsCents: 0, netCents: 0 }
type R = ReturnType<typeof quoteBookSale>
const msg = (r: R) => ('errors' in r ? r.errors.join(' ') : '')
const mustQuote = (r: R): BookSaleQuote => {
  if ('errors' in r) throw new Error(r.errors.join(' '))
  return r.quote
}
const quote111 = (extra: Partial<BookSaleData> = {}, date = D) =>
  quoteBookSale(data(extra), '1975-111222', date, TODAY)

function fakeStorage(failBooksOnce = false) {
  const map = new Map<string, string>()
  let fail = failBooksOnce
  const storage: StorageLike = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      if (fail && k === 'storeops.books.v1' && map.has(k)) { fail = false; throw new Error('full') }
      map.set(k, v)
    },
  }
  return { storage, map }
}
function seeded(extra: Partial<BookSaleData> = {}, failBooksOnce = false) {
  const { storage, map } = fakeStorage(failBooksOnce)
  const d = data(extra)
  saveGames(storage, d.games); saveBooks(storage, d.books); saveSales(storage, d.sales)
  if (d.closes.length) saveCloses(storage, d.closes)
  if (d.draft) saveDraft(storage, d.draft)
  return { storage, map }
}

describe('quote: whole remaining book', () => {
  it('$5, 60 tickets, current 039 = 21 tickets = $105, kind book-sale, price snapshotted', () => {
    const q = mustQuote(quote111())
    expect(q.entry).toEqual({ id: 'book-sale:1975-111222', kind: 'book-sale', date: D,
      gameNumber: '1975', serial: '111222', lastTicket: 39, currentTicket: 60, sold: 21,
      priceCents: 500, amountCents: 10500 })
    expect(q.book).toEqual(book111)
    expect(q.game).toEqual(games[0])
  })
  it('untouched book sells every ticket; one ticket left sells one', () => {
    const fresh = mustQuote(quote111({ books: [active('111222', { currentTicket: 0 })], sales: [] }))
    expect(fresh.entry).toMatchObject({ sold: 60, amountCents: 30000 })
    const last = mustQuote(quote111({ books: [active('111222', { currentTicket: 59 })],
      sales: [sale('111222', { lastTicket: 55, currentTicket: 59, sold: 4 })] }))
    expect(last.entry).toMatchObject({ sold: 1, amountCents: 500 })
  })
  it('scan must match the recorded current ticket (leading-zero game ok)', () => {
    expect(mustQuote(quoteBookSaleScan(data(), '01975-111222-039', D, TODAY)).entry.sold).toBe(21)
    expect(msg(quoteBookSaleScan(data(), 'not a barcode', D, TODAY))).toMatch(/not a valid barcode/i)
  })
  it('mismatch higher or lower is rejected: count it in Sales entry first', () => {
    // 045 = uncounted ordinary sales; absorbing it would mis-attribute $30
    const high = msg(quoteBookSaleScan(data(), '1975-111222-045', D, TODAY))
    expect(high).toMatch(/045.*039|45.*39/)
    expect(high).toMatch(/count.*sales entry first/i)
    expect(msg(quoteBookSaleScan(data(), '1975-111222-030', D, TODAY))).toMatch(/sales entry first/i)
    expect(msg(quoteBookSaleScan(data(), '1975-111222-060', D, TODAY))).toMatch(/does not exist/i)
  })
  it('unknown, inventory, completed, missing game, zero remaining rejected', () => {
    expect(msg(quoteBookSale(data(), '1975-000000', D, TODAY))).toMatch(/unknown book/i)
    expect(msg(quoteBookSale(data(), '1975-333444', D, TODAY))).toMatch(/not active \(inventory\)/i)
    expect(msg(quoteBookSale(data(), '1975-999000', D, TODAY))).toMatch(/not active \(completed\)/i)
    expect(msg(quote111({ games: [] }))).toMatch(/game 1975 no longer exists/i)
    for (const currentTicket of [60, 61])
      expect(msg(quote111({ books: [active('111222', { currentTicket })], sales: [] })))
        .toMatch(/nothing remaining/i)
  })
})

describe('quote: date rules, closed day, draft, history', () => {
  it('future, pre-activation, before latest history, unreal, closed all blocked', () => {
    expect(msg(quote111({}, '2026-12-20'))).toMatch(/future/i)
    expect(msg(quote111({ sales: [] }, '2026-12-09'))).toMatch(/before book .* activated/i)
    expect(msg(quote111({}, '2026-12-16'))).toMatch(/latest sale record \(2026-12-17\)/i)
    expect(msg(quote111({}, '2026-02-31'))).toMatch(/real date/i)
    expect(msg(quote111({ closes: [closedD] }))).toMatch(/closed and locked/i)
    expect(msg(quote111({ books: [active('111222', { activatedDate: undefined })] }))).toMatch(/damaged/i)
    expect(msg(quote111({ books: [active('111222', { activatedDate: '2026-02-31' })] }))).toMatch(/damaged/i)
  })
  it('same-day submitted scan (adjacent) and zero-sale scan are fine', () => {
    expect(mustQuote(quote111({ sales: [sale('111222', { date: D })] })).entry.sold).toBe(21)
    expect(mustQuote(quote111({ sales: [sale('111222',
      { date: D, lastTicket: 39, currentTicket: 39, sold: 0, amountCents: 0 })] })).entry.sold).toBe(21)
    expect(mustQuote(quote111({}, TODAY)).entry.date).toBe(TODAY) // today itself is allowed
  })
  it('a draft entry for this book blocks (any date); a draft for other books does not', () => {
    const mine = { date: '2026-12-17', sessionId: 'x',
      entries: [sale('111222', { id: 'x:1975-111222', lastTicket: 39, currentTicket: 45, sold: 6, amountCents: 3000 })] }
    expect(msg(quote111({ draft: mine }))).toMatch(/unsubmitted.*1975-111222.*submit or remove/i)
    const other = { date: D, sessionId: 'x',
      entries: [sale('555666', { id: 'x:1975-555666', date: D, lastTicket: 55, currentTicket: 57, sold: 2, amountCents: 1000 })] }
    expect(mustQuote(quote111({ draft: other })).entry.sold).toBe(21)
  })
  it('a prior final is recovery, never a new sale; history past current is a ticket gap', () => {
    const final = sale('111222', { id: 's9:1975-111222', kind: 'completed',
      lastTicket: 39, currentTicket: 60, sold: 21, amountCents: 10500 })
    const q = mustQuote(quote111({ sales: [scan111, final] }))
    expect(q).toMatchObject({ recovery: true, entry: final })
    const past = sale('111222', { id: 's2', lastTicket: 39, currentTicket: 50, sold: 11, amountCents: 5500 })
    expect(msg(quote111({ sales: [scan111, past] }))).toMatch(/ticket gap.*damaged/i)
    // a recorded book sale on another day is finished as recorded, not re-dated
    const otherDay = { ...mustQuote(quote111()).entry, date: '2026-12-17' }
    expect(mustQuote(quote111({ sales: [scan111, otherDay] })))
      .toMatchObject({ recovery: true, date: '2026-12-17', entry: otherDay })
    // the same ID with different numbers still aborts at the history guard
    expect(historyConflict([otherDay], [mustQuote(quote111()).entry]))
      .toMatch(/already submitted with different/i)
  })
})

describe('Find Ticket search', () => {
  it('by name, serial, game, key; active only; empty lists active', () => {
    const books = [book111, book555, inventory, completed,
      active('777888', { gameNumber: '2000', location: { kind: 'counter', slot: 3 }, currentTicket: 2 })]
    const keys = (q: string) => searchActiveBooks(books, games, q).map((b) => b.serial)
    expect(keys('')).toEqual(['111222', '555666', '777888'])
    expect(keys('crossword')).toEqual(['111222', '555666'])
    expect(keys('MILLIONS')).toEqual(['777888'])
    expect(keys('555')).toEqual(['555666'])
    expect(keys('2000')).toEqual(['777888'])
    expect(keys('1975-111')).toEqual(['111222'])
    expect(keys('333444')).toEqual([]) // inventory never appears
    expect(keys('999000')).toEqual([]) // completed neither
  })
})

describe('confirm: bound to the shown figures', () => {
  it('completes the book, frees the slot, one record; stale re-confirm sells nothing', () => {
    const { storage } = seeded()
    const q = mustQuote(quoteBookSale(loadBookSaleData(storage), '1975-111222', D, TODAY))
    const r = confirmBookSale(storage, q, TODAY)
    if ('errors' in r) throw new Error(r.errors.join(' '))
    const sold = loadBooks(storage).find((b) => b.serial === '111222')
    expect(sold).toMatchObject({ status: 'completed', currentTicket: 60 })
    expect(sold?.location).toBeUndefined()
    expect(loadSales(storage).filter((e) => e.kind === 'book-sale')).toEqual([q.entry])
    // the freed green slot 7 can be reused at once
    expect('books' in activateBook(loadBooks(storage), '1975-333444', 'green', '7', D)).toBe(true)
    // double-click / stale quote / fresh quote: never a second sale
    expect('errors' in confirmBookSale(storage, q, TODAY)).toBe(true)
    expect(msg(quoteBookSale(loadBookSaleData(storage), '1975-111222', D, TODAY))).toMatch(/completed/i)
    expect(loadSales(storage).filter((e) => e.kind === 'book-sale')).toHaveLength(1)
  })
  it('any relevant fresh-storage change aborts: price, count, close, draft', () => {
    const mutations: [string, (s: StorageLike) => void][] = [
      ['price', (s) => saveGames(s, [{ ...games[0], priceCents: 600 }, games[1]])],
      ['count', (s) => { saveBooks(s, [active('111222', { currentTicket: 45 }), book555, inventory, completed])
        saveSales(s, [scan111, sale('111222', { id: 's2', date: D, lastTicket: 39, currentTicket: 45, sold: 6, amountCents: 3000 })]) }],
      ['close', (s) => saveCloses(s, [closedD])],
      ['draft', (s) => saveDraft(s, { date: D, sessionId: 'x', entries: [sale('111222',
        { id: 'x:1', date: D, lastTicket: 39, currentTicket: 45, sold: 6, amountCents: 3000 })] })],
      ['size', (s) => saveGames(s, [{ ...games[0], ticketsPerBook: 50 }, games[1]])],
    ]
    for (const [name, mutate] of mutations) {
      const { storage } = seeded()
      const q = mustQuote(quoteBookSale(loadBookSaleData(storage), '1975-111222', D, TODAY))
      mutate(storage)
      const r = confirmBookSale(storage, q, TODAY)
      expect('errors' in r && r.errors.join(' '), name).toMatch(/changed since.*nothing was sold/i)
      expect(loadSales(storage).filter((e) => e.kind === 'book-sale'), name).toEqual([])
      expect(loadBooks(storage).find((b) => b.serial === '111222')?.status, name).toBe('active')
    }
  })
  it('an unrelated book counted in another tab does not change these figures', () => {
    const { storage } = seeded()
    const q = mustQuote(quoteBookSale(loadBookSaleData(storage), '1975-111222', D, TODAY))
    saveBooks(storage, [book111, active('555666', { location: { kind: 'green', slot: 8 }, currentTicket: 57 }), inventory, completed])
    saveSales(storage, [scan111, sale('555666', { date: D, lastTicket: 55, currentTicket: 57, sold: 2, amountCents: 1000 })])
    expect('entry' in confirmBookSale(storage, q, TODAY)).toBe(true)
  })
  it('recovery: sale saved but book update failed — re-quote finishes, no duplicate', () => {
    const { storage } = seeded({}, true)
    const q = mustQuote(quoteBookSale(loadBookSaleData(storage), '1975-111222', D, TODAY))
    const r = confirmBookSale(storage, q, TODAY)
    expect('errors' in r && r.errors.join(' ')).toMatch(/recorded.*re-scan/i)
    expect(loadSales(storage).filter((e) => e.kind === 'book-sale')).toHaveLength(1)
    const again = mustQuote(quoteBookSale(loadBookSaleData(storage), '1975-111222', D, TODAY))
    expect('entry' in confirmBookSale(storage, again, TODAY)).toBe(true)
    expect(loadSales(storage).filter((e) => e.kind === 'book-sale')).toHaveLength(1)
    expect(loadBooks(storage).find((b) => b.serial === '111222')?.status).toBe('completed')
  })
  it('damaged storage at confirm fails closed', () => {
    const { storage, map } = seeded()
    const q = mustQuote(quoteBookSale(loadBookSaleData(storage), '1975-111222', D, TODAY))
    map.set('storeops.sales.v1', '{broken')
    const r = confirmBookSale(storage, q, TODAY)
    expect('errors' in r && r.errors.join(' ')).toMatch(/damaged/i)
    expect(map.get('storeops.sales.v1')).toBe('{broken') // never overwritten
  })
})

describe('validator and final-sale sharing', () => {
  const entry = mustQuote(quote111()).entry
  it('book-sale loads; zero book-sale dropped; story 4 no-kind still loads', () => {
    const { storage, map } = fakeStorage()
    const old = { ...scan111 }; delete old.kind
    map.set('storeops.sales.v1', JSON.stringify([old, entry,
      { ...entry, id: 'z', currentTicket: 39, sold: 0, amountCents: 0 },
      { ...entry, id: 'x1' }, // book-sale under a non-deterministic ID: not ours
      { ...entry, id: 'y', kind: 'bogus' }]))
    expect(loadSales(storage)).toEqual([old, entry])
  })
  it('a book-sale row in a draft is dropped as untrustworthy, not submitted', () => {
    const { storage, map } = fakeStorage()
    map.set('storeops.sales.v1.draft', JSON.stringify({ date: D, sessionId: 'x', entries: [entry] }))
    expect(loadDraft(storage)).toBeNull()
  })
  it('historyConflict and commitSales treat both final kinds alike', () => {
    const completedEntry = { ...entry, id: 's9', kind: 'completed' as const }
    expect(historyConflict([entry], [completedEntry])).toMatch(/final sale/i)
    expect(historyConflict([completedEntry], [entry])).toMatch(/final sale/i)
    const after = commitSales([book111], [entry])[0]
    expect(after).toMatchObject({ status: 'completed', currentTicket: 60 })
    expect(after.location).toBeUndefined()
  })
})

describe('story 6 day close recognizes a book sale', () => {
  const entry = mustQuote(quote111()).entry // $105 on D
  const soldBook: Book = { ...book111, status: 'completed', location: undefined, currentTicket: 60 }
  const close = (extra: Partial<Parameters<typeof closeDay>[0]> = {}) => closeDay({
    books: [soldBook], sales: [scan111, entry], closes: [], draft: null, today: TODAY,
    input: { date: D, onlineSales: '0', onlineCancels: '0', onlinePayouts: '0', instantPayouts: '0' },
    ...extra })
  it('closing D after the book sale: resolved, instant includes $105 / 21 tickets', () => {
    expect(close()).toMatchObject({ close: { date: D, instantSalesCents: 10500,
      instantTickets: 21, netCents: 10500 } })
  })
  it('same-day scan plus book sale both count in instant', () => {
    expect(close({ sales: [sale('111222', { date: D }), entry] }))
      .toMatchObject({ close: { instantSalesCents: 12500, instantTickets: 25 } })
  })
  it('sold after D with no D record: explicit warning, confirm closes without it', () => {
    const late = { ...entry, date: TODAY }
    const r = close({ sales: [scan111, late] }) // scan is 12-17, sale 12-19, closing 12-18
    expect('warnings' in r && r.warnings.join(' ')).toMatch(/1975-111222.*2026-12-19/)
    expect(close({ sales: [scan111, late], confirmed: true }))
      .toMatchObject({ close: { instantSalesCents: 0, instantTickets: 0 } })
  })
  it('sold before D is resolved with no warning; two final sales block as damaged', () => {
    const before = close({ input: { date: TODAY, onlineSales: '0', onlineCancels: '0',
      onlinePayouts: '0', instantPayouts: '0' } })
    expect(before).toMatchObject({ close: { date: TODAY, instantSalesCents: 0 } })
    const two = close({ sales: [scan111, entry, { ...entry, id: 's9', kind: 'completed' as const }],
      input: { date: TODAY, onlineSales: '0', onlineCancels: '0', onlinePayouts: '0', instantPayouts: '0' } })
    expect('errors' in two && two.errors.join(' ')).toMatch(/damaged/i)
  })
})

describe('review fixes: damaged rows, games, recovery, gaps, caps', () => {
  const entry = mustQuote(quote111()).entry // book sale 039 -> 060, $105 on D
  const closeArgs = (extra: Partial<Parameters<typeof closeDay>[0]> = {}) => closeDay({
    books: [book111], sales: [scan111, entry], closes: [], draft: null, today: TODAY,
    input: { date: D, onlineSales: '0', onlineCancels: '0', onlinePayouts: '0', instantPayouts: '0' },
    ...extra })
  const errs = (r: ReturnType<typeof closeDay>) => ('errors' in r ? r.errors.join(' ') : '')

  it('duplicate-ID sales rows are damaged, identical or not; every same-ID row is checked', () => {
    for (const dup of [scan111, { ...scan111, currentTicket: 41, sold: 6, amountCents: 3000 }]) {
      const { storage, map } = seeded()
      map.set('storeops.sales.v1', JSON.stringify([scan111, dup]))
      expect(loadSales(storage)).toEqual([scan111]) // first kept, raw backed up
      expect(map.has('storeops.sales.v1.backup')).toBe(true)
      expect(damagedDataError(storage)).toMatch(/damaged \(sales:/i)
    }
    // first same-ID row identical, second different: find() would have passed it
    expect(historyConflict([entry, { ...entry, date: '2026-12-17' }], [entry]))
      .toMatch(/different numbers/i)
    expect(historyConflict([entry, entry], [entry])).toBeNull()
  })

  it('completed finals are validated even with a record dated D', () => {
    const done: Book = { ...book111, status: 'completed', location: undefined, currentTicket: 60 }
    const onD = sale('111222', { date: D })
    expect(errs(closeArgs({ books: [done], sales: [onD] }))).toMatch(/0 completed final.*damaged/i)
    expect(errs(closeArgs({ books: [done],
      sales: [onD, entry, { ...entry, id: 's9', kind: 'completed' as const }] })))
      .toMatch(/2 completed final.*damaged/i)
    expect(closeArgs({ books: [done], sales: [onD, entry] }))
      .toMatchObject({ close: { instantSalesCents: 12500 } }) // one final + D scan still closes
  })

  it('games in damaged data: first-run seed, wiped/duplicated/invalid fail closed', () => {
    const fresh = fakeStorage()
    expect(damagedDataError(fresh.storage)).toBeNull()
    expect(loadGames(fresh.storage).length).toBeGreaterThan(0) // samples seeded, no books
    const wiped = fakeStorage()
    saveBooks(wiped.storage, [book111])
    expect(loadGames(wiped.storage)).toEqual([]) // never reseeded over real books
    expect(wiped.map.has('storeops.games.v1')).toBe(false)
    expect(damagedDataError(wiped.storage)).toMatch(/damaged \(games:/i)
    for (const raw of ['{broken', '{"x":1}',
      JSON.stringify([games[0], { ...games[0], number: '01975' }]), // one game, two spellings
      JSON.stringify([games[0], { ...games[0], number: '3000', priceCents: -5 }]),
      JSON.stringify([games[0], games[0]])]) {
      const { storage, map } = seeded()
      map.set('storeops.games.v1', raw)
      expect(damagedDataError(storage), raw).toMatch(/damaged \(games:/i)
    }
    const noBooks = fakeStorage()
    noBooks.map.set('storeops.books.v1', '[]')
    expect(loadGames(noBooks.storage).length).toBeGreaterThan(0) // empty books is still first run
  })

  it('active book with a final sale blocks the close visibly, either kind, any day', () => {
    expect(errs(closeArgs())).toMatch(/1975-111222 is still active.*final sale.*cannot close.*finish recorded sale/i)
    const soldOut = { ...entry, id: 's9', kind: 'completed' as const }
    expect(errs(closeArgs({ sales: [scan111, soldOut],
      input: { date: TODAY, onlineSales: '0', onlineCancels: '0', onlinePayouts: '0', instantPayouts: '0' } })))
      .toMatch(/still active.*final sale/i)
    expect(errs(closeArgs({ sales: [scan111, entry, soldOut] }))).toMatch(/2 final sales.*damaged/i)
    expect('close' in closeArgs({ confirmed: true })).toBe(false) // no confirm-around
  })

  it('recovery: closed day and changed price/size cannot block or re-price it', () => {
    const { storage } = seeded({ sales: [scan111, entry], closes: [closedD],
      games: [{ ...games[0], priceCents: 600, ticketsPerBook: 30 }, games[1]] })
    // scan path too: 039 no longer exists in a 30-ticket game, but it is the
    // ticket the recorded sale was made from
    expect(mustQuote(quoteBookSaleScan(loadBookSaleData(storage), '1975-111222-039', D, TODAY)))
      .toMatchObject({ recovery: true, entry })
    expect(msg(quoteBookSaleScan(loadBookSaleData(storage), '1975-111222-040', D, TODAY)))
      .toMatch(/recorded final sale.*finish recorded sale/i)
    const q = mustQuote(quoteBookSale(loadBookSaleData(storage), '1975-111222', TODAY, TODAY))
    expect(q).toMatchObject({ recovery: true, date: D, entry }) // recorded figures, not $6 x anything
    expect('entry' in confirmBookSale(storage, q, TODAY)).toBe(true)
    expect(loadSales(storage)).toEqual([scan111, entry]) // no new money, byte for byte
    const book = loadBooks(storage).find((b) => b.serial === '111222')
    expect(book).toMatchObject({ status: 'completed', currentTicket: 60 })
    expect(book?.location).toBeUndefined()
  })

  it('recovery: sold-out final, deleted game, two finals, and a failed book save', () => {
    const soldOut = { ...entry, id: 's9:1975-111222', kind: 'completed' as const }
    const a = seeded({ sales: [scan111, soldOut], closes: [closedD], games: [] })
    const q = mustQuote(quoteBookSale(loadBookSaleData(a.storage), '1975-111222', D, TODAY))
    expect(q).toMatchObject({ recovery: true, entry: soldOut })
    expect(q.game).toBeUndefined()
    expect('entry' in confirmBookSale(a.storage, q, TODAY)).toBe(true)
    expect(loadSales(a.storage)).toEqual([scan111, soldOut])
    expect(msg(quote111({ sales: [scan111, entry, soldOut] }))).toMatch(/2 final sales.*damaged/i)
    const b = seeded({ sales: [scan111, entry] }, true) // book save fails once
    const rq = mustQuote(quoteBookSale(loadBookSaleData(b.storage), '1975-111222', D, TODAY))
    const r = confirmBookSale(b.storage, rq, TODAY)
    expect('errors' in r && r.errors.join(' ')).toMatch(/still in history.*no new money/i)
    expect(loadSales(b.storage)).toEqual([scan111, entry])
    expect('entry' in confirmBookSale(b.storage,
      mustQuote(quoteBookSale(loadBookSaleData(b.storage), '1975-111222', D, TODAY)), TODAY)).toBe(true)
  })

  it('isEntry caps: tickets, price, amount, normalized game number, bounded ID', () => {
    const { storage, map } = fakeStorage()
    const edge = { ...scan111, lastTicket: 0, currentTicket: 1000, sold: 1000,
      priceCents: 100_000, amountCents: 100_000_000 }
    map.set('storeops.sales.v1', JSON.stringify([edge,
      { ...edge, id: 'a', serial: '000001', currentTicket: 1001, sold: 1001, amountCents: 100_100_000 },
      { ...scan111, id: 'b', serial: '000002', priceCents: 100_001, amountCents: 400_004 },
      { ...scan111, id: 'c', serial: '000003', gameNumber: '01975' },
      { ...scan111, id: 'x'.repeat(129), serial: '000004' },
      { ...scan111, id: 'd', serial: '000005', gameNumber: '12345678901' }]))
    expect(loadSales(storage)).toEqual([edge])
    expect(damagedDataError(storage)).toMatch(/damaged \(sales/i)
  })

  it('ticket gap: current must equal latest history, or starting with no history', () => {
    // history ends at 035, book says 039: 4 tickets moved with no record
    expect(msg(quote111({ sales: [sale('111222',
      { lastTicket: 30, currentTicket: 35, sold: 5, amountCents: 2500 })] })))
      .toMatch(/039.*latest recorded ticket 035.*ticket gap.*damaged/i)
    expect(msg(quote111({ sales: [] }))).toMatch(/starting ticket 000.*ticket gap/i)
    expect(mustQuote(quote111({ books: [active('111222', { startingTicket: 39 })], sales: [] }))
      .entry.sold).toBe(21) // received/activated at 039, never sold: no gap
    // a zero-sale scan at current is where history left it
    expect(mustQuote(quote111({ sales: [scan111, sale('111222',
      { id: 's2', lastTicket: 39, currentTicket: 39, sold: 0, amountCents: 0 })] })).entry.sold).toBe(21)
  })

  it('any new entry for a book with a final sale aborts, zero-sale included', () => {
    const zero = sale('111222', { id: 's2', date: TODAY, lastTicket: 60, currentTicket: 60,
      sold: 0, amountCents: 0 })
    expect(historyConflict([entry], [zero])).toMatch(/already has a completed final sale.*no new entry/i)
    expect(historyConflict([entry], [{ ...zero, lastTicket: 60, currentTicket: 61, sold: 1, amountCents: 500 }]))
      .toMatch(/no new entry/i)
    expect(historyConflict([entry], [scan111])).toMatch(/no new entry/i) // even an older scan
    expect(historyConflict([scan111, entry], [entry])).toBeNull() // identical recovery only
  })

  it('Find Ticket requires the typed physical ticket, exact', () => {
    const find = (t: string) => quoteBookSaleFind(data(), '1975-111222', D, TODAY, t)
    for (const bad of ['', ' ', 'abc', '39.5', '-39', '1039'])
      expect(msg(find(bad)), bad).toMatch(/physical book/i)
    expect(msg(find('045'))).toMatch(/045.*039.*sales entry first/i)
    expect(msg(find('030'))).toMatch(/does not match/i)
    expect(mustQuote(find('039')).entry).toEqual(entry)
    expect(mustQuote(find(' 39 ')).entry).toEqual(entry)
  })
})
