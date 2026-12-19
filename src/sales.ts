// Daily sales entry. Scan = next ticket in the dispenser (zero-based), so
// sold = scan - yesterday. Money integer cents, price snapshotted per record.
import { bookKey, findGame, parseBarcode, type Book } from './books'
import type { Game, StorageLike } from './games'

export interface SaleEntry {
  id: string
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
type Result = { entries: SaleEntry[]; entry: SaleEntry; updated: boolean } | { errors: string[] }

export function isRealDate(date: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!m) return false
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3])
}

function apply(books: Book[], games: Game[], entries: SaleEntry[],
  gameNumber: string, serial: string, ticket: number, date: string, sessionId: string): Result {
  if (!isRealDate(date)) return { errors: ['Pick a real date before scanning.'] }
  const key = `${gameNumber}-${serial}`
  const book = books.find((b) => bookKey(b) === key)
  if (!book) return { errors: [`Unknown book ${key}.`] }
  if (book.status !== 'active')
    return { errors: [`Book ${key} is not active (${book.status}); only active books sell.`] }
  const game = findGame(games, gameNumber)
  if (!game) return { errors: [`Game ${gameNumber} no longer exists.`] }
  const last = book.currentTicket ?? book.receivedTicket
  if (ticket < last)
    return { errors: [`Ticket ${ticket} is lower than yesterday's ${last} for ${key}; sales cannot be negative.`] }
  if (ticket >= game.ticketsPerBook)
    return { errors: [`Ticket ${ticket} does not exist in a ${game.ticketsPerBook}-ticket book; a sold-out book gets marked completed.`] }
  const entry: SaleEntry = { id: `${sessionId}:${key}`, date, gameNumber, serial, lastTicket: last, currentTicket: ticket,
    sold: ticket - last, priceCents: game.priceCents, amountCents: (ticket - last) * game.priceCents }
  const updated = entries.some((e) => bookKey(e) === key)
  return { entry, updated,
    entries: updated ? entries.map((e) => (bookKey(e) === key ? entry : e)) : [...entries, entry] }
}

export function scanSale(books: Book[], games: Game[], entries: SaleEntry[],
  barcodeText: string, date: string, sessionId = 'session'): Result {
  const code = parseBarcode(barcodeText)
  if (!code) return { errors: ['Not a valid barcode (expected game-serial-ticket).'] }
  return apply(books, games, entries, code.gameNumber, code.serial, code.ticket, date, sessionId)
}

/** Find/manual fallback when a barcode will not read. */
export function recordSale(books: Book[], games: Game[], entries: SaleEntry[],
  key: string, ticketText: string, date: string, sessionId = 'session'): Result {
  const book = books.find((b) => bookKey(b) === key)
  if (!book) return { errors: [`Unknown book ${key || '(none chosen)'}.`] }
  if (!/^\d{1,3}$/.test(ticketText.trim()))
    return { errors: ['Current ticket must be a whole number.'] }
  return apply(books, games, entries, book.gameNumber, book.serial, Number(ticketText.trim()), date, sessionId)
}

export function sessionTotal(entries: SaleEntry[]): { tickets: number; cents: number } {
  return entries.reduce((t, e) => ({ tickets: t.tickets + e.sold, cents: t.cents + e.amountCents }),
    { tickets: 0, cents: 0 })
}

export function commitSales(books: Book[], entries: SaleEntry[]): Book[] {
  return books.map((b) => {
    const e = entries.find((x) => bookKey(x) === bookKey(b))
    return e ? { ...b, currentTicket: e.currentTicket } : b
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
  return typeof e.id === 'string' && e.id.length > 0 && typeof e.date === 'string' && isRealDate(e.date) &&
    typeof e.gameNumber === 'string' && /^\d+$/.test(e.gameNumber) &&
    typeof e.serial === 'string' && /^\d{6}$/.test(e.serial) &&
    ints.every((n) => Number.isSafeInteger(n) && (n as number) >= 0) &&
    (e.priceCents as number) > 0 &&
    e.sold === (e.currentTicket as number) - (e.lastTicket as number) &&
    e.amountCents === (e.sold as number) * (e.priceCents as number)
}

export function loadSales(storage: StorageLike): SaleEntry[] {
  let raw: string | null
  try { raw = storage.getItem(STORAGE_KEY) } catch { return [] }
  if (raw === null) return []
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { backup(storage, raw); return [] }
  if (!Array.isArray(parsed)) { backup(storage, raw); return [] }
  const entries = parsed.filter(isEntry).map((e) => ({ id: e.id, date: e.date, gameNumber: e.gameNumber,
    serial: e.serial, lastTicket: e.lastTicket, currentTicket: e.currentTicket, sold: e.sold,
    priceCents: e.priceCents, amountCents: e.amountCents }))
  if (entries.length !== parsed.length) backup(storage, raw)
  return entries
}

function backup(storage: StorageLike, raw: string): void {
  try {
    if (storage.getItem(STORAGE_KEY + '.backup') === null)
      storage.setItem(STORAGE_KEY + '.backup', raw)
  } catch { /* storage unavailable */ }
}

export function saveSales(storage: StorageLike, entries: SaleEntry[]): boolean {
  try { storage.setItem(STORAGE_KEY, JSON.stringify(entries)); return true } catch { return false }
}

/** Idempotent append: a retried submit never double-counts an entry. */
export function appendSales(existing: SaleEntry[], entries: SaleEntry[]): SaleEntry[] {
  const ids = new Set(existing.map((e) => e.id))
  return [...existing, ...entries.filter((e) => !ids.has(e.id))]
}

export interface SalesDraft { date: string; sessionId: string; entries: SaleEntry[] }
const DRAFT_KEY = STORAGE_KEY + '.draft'
export function loadDraft(storage: StorageLike): SalesDraft | null {
  try {
    const raw = storage.getItem(DRAFT_KEY)
    if (!raw) return null
    const d = JSON.parse(raw) as SalesDraft
    return isRealDate(d.date) && typeof d.sessionId === 'string' && Array.isArray(d.entries) &&
      d.entries.every(isEntry) ? d : null
  } catch { return null }
}
export function saveDraft(storage: StorageLike, draft: SalesDraft | null): void {
  try { storage.setItem(DRAFT_KEY, JSON.stringify(draft)) } catch { /* unavailable */ }
}
