// Book sale: the whole REMAINING book in one action. Scan/Find only ever
// produces a quote; confirm re-checks fresh storage against exactly what
// was shown (story 5/6 lesson) before a cent is written. Money is integer
// cents, price snapshotted, and the record is kind 'book-sale' so reports
// can tell it from a sold-out book.
import { bookKey, findGame, loadBooks, parseBarcode, saveBooks, type Book } from './books'
import { damagedDataError, isClosed, loadCloses, type DayClose } from './close'
import { loadGames, type Game, type StorageLike } from './games'
import {
  appendSales, commitSales, entryDateError, finalSalesFor, historyConflict, isRealDate, loadDraft,
  loadSales, sameEntry, saveSales, type SaleEntry, type SalesDraft,
} from './sales'

export interface BookSaleData {
  books: Book[]; games: Game[]; sales: SaleEntry[]; closes: DayClose[]; draft: SalesDraft | null
}
export interface BookSaleQuote {
  entry: SaleEntry; book: Book
  // Absent only on a recovery whose game was deleted: the recorded entry
  // needs no game to be finished.
  game?: Game; date: string
  scannedTicket?: number; snapshot: string
  // The entry is already in history (a half-finished save); confirming
  // completes the book from it and records no new money.
  recovery?: boolean
}

export function loadBookSaleData(storage: StorageLike): BookSaleData {
  return { books: loadBooks(storage), games: loadGames(storage), sales: loadSales(storage),
    closes: loadCloses(storage), draft: loadDraft(storage) }
}

/** Find Ticket: active books by game number, serial, or game name. */
export function searchActiveBooks(books: Book[], games: Game[], query: string): Book[] {
  const q = query.trim().toLowerCase()
  const compact = q.replace(/[\s-]/g, '')
  return books.filter((b) => b.status === 'active' && (!q ||
    (findGame(games, b.gameNumber)?.name ?? '').toLowerCase().includes(q) ||
    (!!compact && bookKey(b).replace('-', '').includes(compact))))
}

/**
 * Everything a confirm click is approving, as one comparable string: the
 * date, the book and game records, the book's history, whether the day is
 * closed, and any draft entry for the book. An unrelated book counted in
 * another tab changes none of these figures and does not abort; anything
 * that could change the amount, the tickets, or the legality does.
 */
export function bookSaleSnapshot(data: BookSaleData, key: string, date: string): string {
  const book = data.books.find((b) => bookKey(b) === key)
  return JSON.stringify({ date, key, book: book ?? null,
    game: book ? findGame(data.games, book.gameNumber) ?? null : null,
    history: data.sales.filter((e) => bookKey(e) === key).map((e) => JSON.stringify(e)).sort(),
    closed: isClosed(data.closes, date),
    draft: data.draft?.entries.filter((e) => bookKey(e) === key) ?? [] })
}

const pad = (n: number) => String(n).padStart(3, '0')

/**
 * Quote a book sale from data the caller loaded fresh; writes nothing.
 * Active books only (an inventory book is activated first -- whether real
 * whole-book sales ever come from inventory is an open question for Sid,
 * PLAN story 7). Same date rules as sales entry, closed days locked, a
 * draft entry for the book blocks, history conflicts abort.
 */
export function quoteBookSale(data: BookSaleData, key: string, date: string, today: string,
  scannedTicket?: number): { quote: BookSaleQuote } | { errors: string[] } {
  const book = data.books.find((b) => bookKey(b) === key)
  if (!book) return { errors: [`Unknown book ${key || '(none chosen)'}.`] }
  if (book.status !== 'active')
    return { errors: [`Book ${key} is not active (${book.status}); only a book on sale can be ` +
      'sold whole. An inventory book must be put on sale first.'] }
  const mine = data.sales.filter((e) => bookKey(e) === key)
  const finals = finalSalesFor(mine, key)
  if (finals.length > 1)
    return { errors: [`Book ${key} is still active but has ${finals.length} final sales in ` +
      'history — damaged data. Nothing was sold; repair the stored data first.'] }
  if (finals.length === 1) {
    // Recovery, from the recorded entry alone: the sale saved but the book
    // update failed. The chosen date, a closed day, and the game's current
    // price or size (or the game itself) cannot change money already in
    // history, so none of them may block finishing it. A scan, if one was
    // made, must be the ticket the book was sold from.
    const entry = finals[0]
    if (scannedTicket !== undefined && scannedTicket !== entry.lastTicket)
      return { errors: [`Book ${key} already has a recorded final sale (${entry.date}), sold ` +
        `from ticket ${pad(entry.lastTicket)}; ticket ${pad(scannedTicket)} is not that ticket. ` +
        'Use Finish recorded sale in Find Ticket to complete it with no new money.'] }
    return { quote: { entry, book, game: findGame(data.games, book.gameNumber),
      date: entry.date, scannedTicket, recovery: true,
      snapshot: bookSaleSnapshot(data, key, entry.date) } }
  }
  if (!isRealDate(date)) return { errors: ['Pick a real date for the book sale.'] }
  if (!book.activatedDate || !isRealDate(book.activatedDate))
    return { errors: [`Book ${key} is active but has no valid activation date — damaged data. ` +
      'Nothing was sold; repair the stored data first.'] }
  if (isClosed(data.closes, date))
    return { errors: [`${date} is closed and locked. A book sale can no longer be entered into this day.`] }
  const dateError = entryDateError(book, date, { today, history: data.sales })
  if (dateError) return { errors: [dateError] }
  const game = findGame(data.games, book.gameNumber)
  if (!game) return { errors: [`Game ${book.gameNumber} no longer exists.`] }
  if (data.draft?.entries.some((e) => bookKey(e) === key))
    return { errors: [`There is an unsubmitted sales draft entry for ${key}. Submit or remove ` +
      'that entry in Sales entry first, or the remaining tickets would be wrong.'] }
  const current = book.currentTicket ?? book.receivedTicket
  const remaining = game.ticketsPerBook - current
  if (remaining <= 0)
    return { errors: [`Book ${key} is at ticket ${current} in a ${game.ticketsPerBook}-ticket ` +
      'book; nothing remaining to sell, so no book sale can be recorded.'] }
  if (scannedTicket !== undefined) {
    if (scannedTicket >= game.ticketsPerBook)
      return { errors: [`Ticket ${pad(scannedTicket)} does not exist in a ${game.ticketsPerBook}-ticket book.`] }
    // Never absorbed: a higher scan is uncounted ordinary sales, a lower
    // one the wrong book or bad data. Either way "remaining" on screen
    // would not be what is physically in the book.
    if (scannedTicket !== current)
      return { errors: [`Ticket ${pad(scannedTicket)} does not match book ${key}'s ` +
        `recorded current ticket ${pad(current)}. Count the book in Sales entry first and ` +
        'submit, then sell the book — uncounted tickets are never absorbed into a book sale.'] }
  }
  // Ticket gap: the recorded current ticket must be exactly where history
  // left the book (its latest recorded ticket, or the starting ticket with
  // no history). Current past history means tickets moved with no sale
  // record -- money already missing, which a book sale from current would
  // bury; history past current would sell tickets twice.
  const expected = mine.length ? Math.max(...mine.map((e) => e.currentTicket))
    : book.startingTicket ?? book.receivedTicket
  if (current !== expected)
    return { errors: [`Book ${key}'s recorded current ticket ${pad(current)} does not match ` +
      (mine.length ? `its sale history (latest recorded ticket ${pad(expected)})`
        : `its starting ticket ${pad(expected)}, with no sales yet`) +
      ' — a ticket gap, damaged data. Nothing was sold; repair the stored data first.'] }
  // Deterministic ID: one book sale per book ever, and a retry after a
  // half-failed save is the identical entry, not a second sale.
  const entry: SaleEntry = { id: `book-sale:${key}`, kind: 'book-sale', date,
    gameNumber: book.gameNumber, serial: book.serial, lastTicket: current,
    currentTicket: game.ticketsPerBook, sold: remaining, priceCents: game.priceCents,
    amountCents: remaining * game.priceCents }
  const conflict = historyConflict(data.sales, [entry])
  if (conflict) return { errors: [conflict] }
  return { quote: { entry, book, game, date, scannedTicket,
    snapshot: bookSaleSnapshot(data, key, date) } }
}

export function quoteBookSaleScan(data: BookSaleData, barcodeText: string, date: string,
  today: string): { quote: BookSaleQuote } | { errors: string[] } {
  const code = parseBarcode(barcodeText)
  if (!code) return { errors: ['Not a valid barcode (expected game-serial-ticket).'] }
  return quoteBookSale(data, bookKey(code), date, today, code.ticket)
}

/**
 * Find Ticket: the barcode will not read, so the current ticket printed on
 * the physical book is typed instead -- and must match the recorded ticket
 * exactly, the same check a scan gets. Choosing a book from a list alone
 * never sells whatever the records happen to say is remaining.
 */
export function quoteBookSaleFind(data: BookSaleData, key: string, date: string,
  today: string, ticketText: string): { quote: BookSaleQuote } | { errors: string[] } {
  if (!/^\d{1,3}$/.test(ticketText.trim()))
    return { errors: ['Type the current ticket printed on the physical book (a whole ' +
      'number like 039) before selling it through Find Ticket.'] }
  return quoteBookSale(data, key, date, today, Number(ticketText.trim()))
}

const CHANGED = 'The book, price, or day changed since this sale was shown (another tab or ' +
  'session). Nothing was sold; the screen is refreshed — re-scan the book and review the ' +
  'current figures.'

/**
 * Confirm a shown quote against fresh storage. Damaged data fails closed;
 * a snapshot difference aborts; the sale is re-quoted and must be the
 * identical entry; the snapshot is checked once more immediately before
 * writing. Sequential tabs are covered; truly simultaneous tabs are not
 * atomic in localStorage (deferred, PLAN) — no lock is pretended here.
 */
export function confirmBookSale(storage: StorageLike, quote: BookSaleQuote, today: string):
  { entry: SaleEntry; books: Book[] } | { errors: string[] } {
  const damaged = damagedDataError(storage)
  if (damaged) return { errors: [damaged] }
  const key = bookKey(quote.entry)
  const fresh = loadBookSaleData(storage)
  if (bookSaleSnapshot(fresh, key, quote.date) !== quote.snapshot) return { errors: [CHANGED] }
  const again = quoteBookSale(fresh, key, quote.date, today, quote.scannedTicket)
  if ('errors' in again) return again
  if (!sameEntry(again.quote.entry, quote.entry) ||
      !!again.quote.recovery !== !!quote.recovery) return { errors: [CHANGED] }
  const last = loadBookSaleData(storage)
  if (bookSaleSnapshot(last, key, quote.date) !== quote.snapshot) return { errors: [CHANGED] }
  // Recovery writes no sales at all: the recorded entry is the money, and
  // only the book is behind.
  if (!quote.recovery && !saveSales(storage, appendSales(last.sales, [quote.entry])))
    return { errors: ['Could not save — storage unavailable or full. Nothing was sold.'] }
  const books = commitSales(last.books, [quote.entry])
  if (!saveBooks(storage, books))
    return { errors: [quote.recovery
      ? 'The recorded sale is still in history but the book could not be updated — storage ' +
        'unavailable or full. Finish the recorded sale again; no new money will be recorded.'
      : 'The book sale was recorded but the book could not be updated — storage ' +
        'unavailable or full. Re-scan the book, or use Finish recorded sale in Find Ticket, ' +
        'to complete it; the sale itself will not be counted twice.'] }
  return { entry: quote.entry, books }
}
