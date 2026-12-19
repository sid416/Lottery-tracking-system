// Daily sales entry. Scan = next ticket in the dispenser (zero-based), so
// sold = scan - yesterday. Money integer cents, price snapshotted per record.
import { bookKey, findGame, parseBarcode, type Book } from './books'
import { backupRaw, normalizeGameNumber, type Game, type StorageLike } from './games'

export interface SaleEntry {
  id: string
  // Absent on story 4 records, which are scans.
  kind?: 'scan' | 'completed' | 'book-sale'
  date: string
  gameNumber: string
  serial: string
  lastTicket: number
  currentTicket: number
  sold: number
  priceCents: number
  amountCents: number
}

const STORAGE_KEY = 'storeops.sales.v1'

/**
 * A final sale ends a book: sold out ('completed', story 5) or the whole
 * remaining book sold at once ('book-sale', story 7). Every place that
 * cares -- completing the book, refusing a second final sale, day-close
 * accounting -- must treat both alike, so there is one predicate.
 */
export function isFinalSale(e: SaleEntry): boolean {
  return e.kind === 'completed' || e.kind === 'book-sale'
}

/** A book's final sales, one per ID (first row, like the loader): duplicate-ID
 * rows in storage are damaged data, and one ID is never two sales. */
export function finalSalesFor(history: SaleEntry[], key: string): SaleEntry[] {
  const ids = new Set<string>()
  return history.filter((e) => bookKey(e) === key && isFinalSale(e) &&
    !ids.has(e.id) && !!ids.add(e.id))
}

type Result = { entries: SaleEntry[]; entry: SaleEntry; updated: boolean } | { errors: string[] }

export function isRealDate(date: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!m) return false
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3])
}

/** Fresh context for date rules; optional so old callers keep their contract. */
export interface SaleDateContext { today?: string; history?: SaleEntry[] }

/**
 * A sale cannot be dated in the future, before the book was put on sale, or
 * before that book's latest history record (backdating past a recorded day
 * would rewrite which day earned the money; same-day later shifts are fine).
 */
export function entryDateError(book: Book, date: string, ctx: SaleDateContext = {}): string | null {
  if (ctx.today && date > ctx.today)
    return `${date} is in the future; sales cannot be entered for a day that has not happened.`
  if (book.activatedDate && isRealDate(book.activatedDate) && date < book.activatedDate)
    return `${date} is before book ${bookKey(book)} was activated (${book.activatedDate}); it was not on sale then.`
  const latest = (ctx.history ?? []).filter((e) => bookKey(e) === bookKey(book))
    .map((e) => e.date).sort().at(-1)
  if (latest && date < latest)
    return `${date} is before book ${bookKey(book)}'s latest sale record (${latest}); ` +
      'a sale cannot be backdated past a day already recorded for that book.'
  return null
}

function activeBook(books: Book[], games: Game[], key: string, date: string, ctx: SaleDateContext = {}):
  { book: Book; game: Game; last: number } | { errors: string[] } {
  if (!isRealDate(date)) return { errors: ['Pick a real date before counting.'] }
  const book = books.find((b) => bookKey(b) === key)
  if (!book) return { errors: [`Unknown book ${key}.`] }
  if (book.status !== 'active')
    return { errors: [`Book ${key} is not active (${book.status}); only active books sell.`] }
  const dateError = entryDateError(book, date, ctx)
  if (dateError) return { errors: [dateError] }
  const game = findGame(games, book.gameNumber)
  if (!game) return { errors: [`Game ${book.gameNumber} no longer exists.`] }
  return { book, game, last: book.currentTicket ?? book.receivedTicket }
}

/** One entry per book per session: a new entry replaces the book's old one. */
function upsert(entries: SaleEntry[], entry: SaleEntry): Result {
  const updated = entries.some((e) => bookKey(e) === bookKey(entry))
  return { entry, updated,
    entries: updated ? entries.map((e) => (bookKey(e) === bookKey(entry) ? entry : e)) : [...entries, entry] }
}

function apply(books: Book[], games: Game[], entries: SaleEntry[],
  gameNumber: string, serial: string, ticket: number, date: string, sessionId: string,
  ctx: SaleDateContext = {}): Result {
  const key = `${gameNumber}-${serial}`
  const found = activeBook(books, games, key, date, ctx)
  if ('errors' in found) return found
  const { game, last } = found
  if (ticket < last)
    return { errors: [`Ticket ${ticket} is lower than yesterday's ${last} for ${key}; sales cannot be negative.`] }
  if (ticket >= game.ticketsPerBook)
    return { errors: [`Ticket ${ticket} does not exist in a ${game.ticketsPerBook}-ticket book; a sold-out book gets marked completed.`] }
  return upsert(entries, { id: `${sessionId}:${key}`, kind: 'scan', date, gameNumber, serial,
    lastTicket: last, currentTicket: ticket, sold: ticket - last, priceCents: game.priceCents,
    amountCents: (ticket - last) * game.priceCents })
}

/**
 * Sold-out book: record the final sale last -> ticketsPerBook as a session
 * entry (the last tickets have nothing to scan and must not vanish). The
 * book itself only completes, and its slot only frees, on Submit.
 */
export function markCompleted(books: Book[], games: Game[], entries: SaleEntry[],
  key: string, date: string, sessionId = 'session', ctx: SaleDateContext = {}): Result {
  const found = activeBook(books, games, key, date, ctx)
  if ('errors' in found) return found
  const { book, game, last } = found
  if (last >= game.ticketsPerBook)
    return { errors: [`Book ${key} is at ticket ${last} in a ${game.ticketsPerBook}-ticket book; ` +
      'nothing remaining to sell, so no final sale can be recorded.'] }
  const sold = game.ticketsPerBook - last
  return upsert(entries, { id: `${sessionId}:${key}`, kind: 'completed', date,
    gameNumber: book.gameNumber, serial: book.serial, lastTicket: last,
    currentTicket: game.ticketsPerBook, sold, priceCents: game.priceCents,
    amountCents: sold * game.priceCents })
}

export function scanSale(books: Book[], games: Game[], entries: SaleEntry[],
  barcodeText: string, date: string, sessionId = 'session', ctx: SaleDateContext = {}): Result {
  const code = parseBarcode(barcodeText)
  if (!code) return { errors: ['Not a valid barcode (expected game-serial-ticket).'] }
  return apply(books, games, entries, code.gameNumber, code.serial, code.ticket, date, sessionId, ctx)
}

/** Find/manual fallback when a barcode will not read. */
export function recordSale(books: Book[], games: Game[], entries: SaleEntry[],
  key: string, ticketText: string, date: string, sessionId = 'session', ctx: SaleDateContext = {}): Result {
  const book = books.find((b) => bookKey(b) === key)
  if (!book) return { errors: [`Unknown book ${key || '(none chosen)'}.`] }
  if (!/^\d{1,3}$/.test(ticketText.trim()))
    return { errors: ['Current ticket must be a whole number.'] }
  return apply(books, games, entries, book.gameNumber, book.serial, Number(ticketText.trim()), date, sessionId, ctx)
}

export function sessionTotal(entries: SaleEntry[]): { tickets: number; cents: number } {
  return entries.reduce((t, e) => ({ tickets: t.tickets + e.sold, cents: t.cents + e.amountCents }),
    { tickets: 0, cents: 0 })
}

export function commitSales(books: Book[], entries: SaleEntry[]): Book[] {
  return books.map((b) => {
    const e = entries.find((x) => bookKey(x) === bookKey(b))
    if (!e) return b
    // A completed book leaves its location, so the slot can be reused.
    return isFinalSale(e)
      ? { ...b, status: 'completed' as const, currentTicket: e.currentTicket, location: undefined }
      : { ...b, currentTicket: e.currentTicket }
  })
}

/** Story 5 seam: active books with no entry this session. */
export function unscannedBooks(books: Book[], entries: SaleEntry[]): Book[] {
  return books.filter((b) => b.status === 'active' && !entries.some((e) => bookKey(e) === bookKey(b)))
}

function isEntry(v: unknown): v is SaleEntry {
  if (typeof v !== 'object' || v === null) return false
  const e = v as Record<string, unknown>
  const ints = [e.lastTicket, e.currentTicket, e.sold, e.priceCents, e.amountCents]
  // Bounded like the game that produced it: a book holds at most 1000
  // tickets at at most $1,000 each, so an entry is at most $1,000,000.
  // The game number must be the normalized one books carry (1975, never
  // 01975), or the record would name a book that does not exist.
  return typeof e.id === 'string' && e.id.length > 0 && e.id.length <= 128 &&
    (e.kind === undefined || e.kind === 'scan' ||
      (e.kind === 'completed' && (e.sold as number) > 0) ||
      // A book sale's ID is deterministic (one per book ever, story 7), so
      // a book-sale row under any other ID is not one this app wrote.
      (e.kind === 'book-sale' && (e.sold as number) > 0 &&
        e.id === `book-sale:${e.gameNumber as string}-${e.serial as string}`)) &&
    typeof e.date === 'string' && isRealDate(e.date) &&
    typeof e.gameNumber === 'string' && /^\d{1,10}$/.test(e.gameNumber) &&
    e.gameNumber === normalizeGameNumber(e.gameNumber) &&
    typeof e.serial === 'string' && /^\d{6}$/.test(e.serial) &&
    ints.every((n) => Number.isSafeInteger(n) && (n as number) >= 0) &&
    (e.lastTicket as number) <= 1000 && (e.currentTicket as number) <= 1000 &&
    (e.sold as number) <= 1000 && (e.priceCents as number) > 0 &&
    (e.priceCents as number) <= 100_000 && (e.amountCents as number) <= 100_000_000 &&
    e.sold === (e.currentTicket as number) - (e.lastTicket as number) &&
    e.amountCents === (e.sold as number) * (e.priceCents as number)
}

function cleanEntry(e: SaleEntry): SaleEntry {
  return { id: e.id, ...(e.kind ? { kind: e.kind } : {}), date: e.date,
    gameNumber: e.gameNumber, serial: e.serial, lastTicket: e.lastTicket,
    currentTicket: e.currentTicket, sold: e.sold, priceCents: e.priceCents,
    amountCents: e.amountCents }
}

export function loadSales(storage: StorageLike): SaleEntry[] {
  let raw: string | null
  try { raw = storage.getItem(STORAGE_KEY) } catch { return [] }
  if (raw === null) return []
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { backup(storage, raw); return [] }
  if (!Array.isArray(parsed)) { backup(storage, raw); return [] }
  // An entry ID is written once, ever (appendSales dedupes), so a second
  // row under the same ID -- identical or not -- is corruption, not a
  // retry. Dropping it (raw backed up) makes damagedDataError fail closed
  // on the row count instead of quietly counting one copy.
  const ids = new Set<string>()
  const entries = parsed.filter((e): e is SaleEntry =>
    isEntry(e) && !ids.has(e.id) && !!ids.add(e.id)).map(cleanEntry)
  if (entries.length !== parsed.length) backup(storage, raw)
  return entries
}

function backup(storage: StorageLike, raw: string, key = STORAGE_KEY): void { backupRaw(storage, key, raw) }

export function saveSales(storage: StorageLike, entries: SaleEntry[]): boolean {
  try { storage.setItem(STORAGE_KEY, JSON.stringify(entries)); return true } catch { return false }
}

/** Idempotent append: a retried submit never double-counts an entry,
 * and a repeated ID inside one batch is only appended once. */
export function appendSales(existing: SaleEntry[], entries: SaleEntry[]): SaleEntry[] {
  const ids = new Set(existing.map((e) => e.id))
  const fresh = entries.filter((e) => !ids.has(e.id) && ids.add(e.id))
  return [...existing, ...fresh]
}

export function sameEntry(a: SaleEntry, b: SaleEntry): boolean {
  return a.id === b.id && (a.kind ?? 'scan') === (b.kind ?? 'scan') &&
    a.date === b.date && bookKey(a) === bookKey(b) &&
    a.lastTicket === b.lastTicket && a.currentTicket === b.currentTicket &&
    a.sold === b.sold && a.priceCents === b.priceCents && a.amountCents === b.amountCents
}

/**
 * Money already in history must never be sold twice. Returns a visible
 * reason to abort a submit, or null. An identical entry ID is the one
 * allowed repeat (a retry after sales saved but books did not);
 * the same ID with different numbers (every same-ID row is checked, not
 * just the first), any new entry at all for a book that already has a
 * final sale -- scan, zero-sale scan, or another final -- and any ticket
 * range overlapping a recorded sale all abort. For a book still on sale,
 * adjacent ranges (yesterday ended where today begins) and zero-sale
 * scans are fine. Story 10 undo must revisit this: undoing a completed
 * book and re-selling its tickets needs a reversal/audit record first,
 * not a silent pass through this guard.
 */
export function historyConflict(history: SaleEntry[], entries: SaleEntry[]): string | null {
  for (const e of entries) {
    if (history.filter((h) => h.id === e.id).some((h) => !sameEntry(h, e)))
      return `Entry for ${bookKey(e)} was already submitted with different numbers. ` +
        'Nothing was saved; remove that entry and re-check the book.'
    const prior = history.filter((h) => h.id !== e.id && bookKey(h) === bookKey(e))
    // A book with a final sale has ended: only re-applying that identical
    // recorded entry (recovery) may touch it. Even a zero-sale scan is a
    // new record on a book that is gone, and would resolve day closes it
    // has no business resolving.
    if (prior.some(isFinalSale))
      return `Book ${bookKey(e)} already has a completed final sale in history. ` +
        'Nothing was saved; no new entry (scan, zero-sale scan, completed, or book sale) ' +
        'can be added to a book that already ended.'
    if (prior.some((h) => e.sold > 0 && h.sold > 0 &&
        e.lastTicket < h.currentTicket && h.lastTicket < e.currentTicket))
      return `Entry for ${bookKey(e)} overlaps a sale already in history ` +
        '(those tickets were already sold). Nothing was saved; remove that entry and re-check the book.'
  }
  return null
}

export interface SalesDraft { date: string; sessionId: string; entries: SaleEntry[] }
const DRAFT_KEY = STORAGE_KEY + '.draft'
export function loadDraft(storage: StorageLike): SalesDraft | null {
  let raw: string | null
  try { raw = storage.getItem(DRAFT_KEY) } catch { return null }
  if (!raw) return null
  let d: unknown
  try { d = JSON.parse(raw) } catch { backup(storage, raw, DRAFT_KEY); return null }
  if (d === null) return null
  const draft = d as Partial<SalesDraft>
  if (typeof d !== 'object' || typeof draft.date !== 'string' || !isRealDate(draft.date) ||
      typeof draft.sessionId !== 'string' || !draft.sessionId || !Array.isArray(draft.entries)) {
    backup(storage, raw, DRAFT_KEY)
    return null
  }
  // Keep every entry that is still trustworthy instead of nuking the whole
  // unsubmitted count over one bad row: valid shape, dated the draft's day,
  // and the first entry only per book and per ID (one entry per book per
  // session is the invariant; later duplicates are corruption, not edits).
  // Anything discarded leaves the raw draft backed up first.
  const ids = new Set<string>(), books = new Set<string>()
  // A book sale is committed on its own screen, never a session entry: a
  // book-sale row here is corruption, and dropping it makes the damaged-
  // data check fail closed instead of submitting it through Sales entry.
  const entries = draft.entries.filter((e): e is SaleEntry => isEntry(e) && e.kind !== 'book-sale' &&
    e.date === draft.date &&
    !ids.has(e.id) && !books.has(bookKey(e)) && !!ids.add(e.id) && !!books.add(bookKey(e)))
    .map(cleanEntry)
  if (entries.length !== draft.entries.length) backup(storage, raw, DRAFT_KEY)
  return entries.length ? { date: draft.date, sessionId: draft.sessionId, entries } : null
}
/** False when the draft could not be saved -- the caller must say so: a
 *  silently dropped draft is an unsubmitted count the user thinks is safe. */
export function saveDraft(storage: StorageLike, draft: SalesDraft | null): boolean {
  try { storage.setItem(DRAFT_KEY, JSON.stringify(draft)); return true } catch { return false }
}
