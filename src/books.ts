// Book domain + localStorage repository. A book is identified by normalized
// game number + 6-digit serial; tickets are zero-based (000-059 on a
// 60-ticket book), so a scan number equals tickets sold so far.
import { normalizeGameNumber, type Game, type StorageLike } from './games'

export type BookStatus = 'inventory' | 'active' | 'completed'

export type LocationKind = 'counter' | 'black' | 'green'
export interface Location { kind: LocationKind; slot: number }
// Sid's store: counter bins to 68, black machine 24 slots, green 28.
export const LOCATION_LIMITS: Record<LocationKind, number> = { counter: 68, black: 24, green: 28 }
export function locationLabel(loc: Location | undefined): string {
  if (!loc) return '—'
  if (loc.kind === 'counter') return `Counter bin ${loc.slot}`
  // Slot numbers are row-major, 4 columns (black 6x4, green 7x4): slot 7 = R2C3.
  const row = Math.floor((loc.slot - 1) / 4) + 1, col = ((loc.slot - 1) % 4) + 1
  return `${loc.kind[0].toUpperCase()}${loc.kind.slice(1)} machine slot ${loc.slot} (R${row}C${col})`
}
function isLocation(v: unknown): v is Location {
  if (typeof v !== 'object' || v === null) return false
  const l = v as Record<string, unknown>
  return (l.kind === 'counter' || l.kind === 'black' || l.kind === 'green') &&
    Number.isSafeInteger(l.slot) && (l.slot as number) >= 1 &&
    (l.slot as number) <= LOCATION_LIMITS[l.kind as LocationKind]
}

export interface Book {
  gameNumber: string
  serial: string
  status: BookStatus
  receivedDate: string
  receivedTicket: number
  location?: Location
  activatedDate?: string
  startingTicket?: number
  currentTicket?: number
}

export interface Barcode {
  gameNumber: string
  serial: string
  ticket: number
}

const STORAGE_KEY = 'storeops.books.v1'

export function bookKey(b: Pick<Book, 'gameNumber' | 'serial'>): string {
  return `${b.gameNumber}-${b.serial}`
}

/**
 * Parse game-serial-ticket. Dashes optional; undashed only at 13/14 digits
 * (game + 6-digit serial + 3-digit ticket), never guessed otherwise.
 */
export function parseBarcode(text: string): Barcode | null {
  const t = text.trim()
  let game: string, serial: string, ticket: string
  const dashed = /^(\d{1,10})-(\d{6})-(\d{3})$/.exec(t)
  if (dashed) {
    ;[, game, serial, ticket] = dashed
  } else if (/^\d{13,14}$/.test(t)) {
    game = t.slice(0, -9)
    serial = t.slice(-9, -3)
    ticket = t.slice(-3)
  } else {
    return null
  }
  const gameNumber = normalizeGameNumber(game)
  return gameNumber ? { gameNumber, serial, ticket: Number(ticket) } : null
}

export function findGame(games: Game[], gameNumber: string): Game | undefined {
  return games.find((g) => normalizeGameNumber(g.number) === gameNumber)
}

export function addBook(
  books: Book[],
  games: Game[],
  barcodeText: string,
  date: string,
): { book: Book } | { errors: string[] } {
  const code = parseBarcode(barcodeText)
  if (!code) return { errors: ['Not a valid barcode (expected game-serial-ticket, e.g. 1975-111222-000).'] }
  const game = findGame(games, code.gameNumber)
  if (!game) return { errors: [`Unknown game ${code.gameNumber}. Add it in Game info first.`] }
  if (books.some((b) => bookKey(b) === bookKey(code)))
    return { errors: [`Book ${bookKey(code)} is already in the system.`] }
  if (code.ticket >= game.ticketsPerBook)
    return { errors: [`Ticket ${code.ticket} does not exist in a ${game.ticketsPerBook}-ticket book.`] }
  return {
    book: {
      gameNumber: code.gameNumber,
      serial: code.serial,
      status: 'inventory',
      receivedDate: date,
      receivedTicket: code.ticket,
    },
  }
}

function isBook(v: unknown): v is Book {
  if (typeof v !== 'object' || v === null) return false
  const b = v as Record<string, unknown>
  return (
    typeof b.gameNumber === 'string' && normalizeGameNumber(b.gameNumber) !== null &&
    typeof b.serial === 'string' && /^\d{6}$/.test(b.serial) &&
    (b.status === 'inventory' || b.status === 'active' || b.status === 'completed') &&
    typeof b.receivedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.receivedDate) &&
    Number.isSafeInteger(b.receivedTicket) && (b.receivedTicket as number) >= 0 && (b.receivedTicket as number) <= 999 &&
    (b.location === undefined || isLocation(b.location)) &&
    (b.activatedDate === undefined || (typeof b.activatedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.activatedDate))) &&
    [b.startingTicket, b.currentTicket].every((n) => n === undefined ||
      (Number.isSafeInteger(n) && (n as number) >= 0 && (n as number) <= 1000)) &&
    (b.status !== 'active' || (isLocation(b.location) && b.activatedDate !== undefined &&
      b.startingTicket !== undefined && b.currentTicket !== undefined))
  )
}

export function loadBooks(storage: StorageLike): Book[] {
  let raw: string | null
  try {
    raw = storage.getItem(STORAGE_KEY)
  } catch {
    return []
  }
  if (raw === null) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    backup(storage, raw)
    return []
  }
  if (!Array.isArray(parsed)) {
    backup(storage, raw)
    return []
  }
  const seen = new Set<string>()
  const activeLocations = new Set<string>()
  const books: Book[] = []
  for (const v of parsed) {
    if (!isBook(v)) continue
    const book: Book = { gameNumber: normalizeGameNumber(v.gameNumber) as string, serial: v.serial,
      status: v.status, receivedDate: v.receivedDate, receivedTicket: v.receivedTicket,
      ...(v.location ? { location: { kind: v.location.kind, slot: v.location.slot } } : {}),
      ...(v.activatedDate ? { activatedDate: v.activatedDate } : {}),
      ...(v.startingTicket !== undefined ? { startingTicket: v.startingTicket } : {}),
      ...(v.currentTicket !== undefined ? { currentTicket: v.currentTicket } : {}) }
    if (seen.has(bookKey(book))) continue
    if ((book.currentTicket ?? 0) < (book.startingTicket ?? 0)) continue
    if (book.status === 'active' && book.location) {
      const loc = `${book.location.kind}-${book.location.slot}`
      if (activeLocations.has(loc)) continue
      activeLocations.add(loc)
    }
    seen.add(bookKey(book))
    books.push(book)
  }
  if (books.length !== parsed.length) backup(storage, raw)
  return books
}

function backup(storage: StorageLike, raw: string): void {
  try {
    if (storage.getItem(STORAGE_KEY + '.backup') === null)
      storage.setItem(STORAGE_KEY + '.backup', raw)
  } catch {
    /* storage unavailable; nothing else can be done */
  }
}

export function saveBooks(storage: StorageLike, books: Book[]): boolean {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(books))
    return true
  } catch {
    return false
  }
}

/** Local (not UTC) calendar date, YYYY-MM-DD. */
export function localToday(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}

/** Block edits that would orphan or invalidate books already referencing a game. */
export function gameEditConflict(books: Book[], editingNumber: string, next: Game): string | null {
  const old = normalizeGameNumber(editingNumber)
  const mine = books.filter((b) => b.gameNumber === old)
  if (!mine.length) return null
  if (next.number !== old)
    return `Game ${old} has ${mine.length} book(s); it cannot be renumbered.`
  const highest = Math.max(...mine.map((b) => Math.max(b.receivedTicket,
    b.status === 'completed' ? (b.currentTicket ?? 1) - 1 : (b.currentTicket ?? 0))))
  if (next.ticketsPerBook <= highest)
    return `A book of game ${old} is already at ticket ${highest}; tickets per book cannot shrink below that.`
  return null
}

export function activateBook(
  books: Book[],
  key: string,
  kind: LocationKind,
  slotText: string,
  date: string,
): { books: Book[] } | { errors: string[] } {
  if (!(kind in LOCATION_LIMITS)) return { errors: ['Unknown location.'] }
  const book = books.find((b) => bookKey(b) === key)
  if (!book) return { errors: [`Unknown book ${key || '(none chosen)'}.`] }
  if (book.status !== 'inventory')
    return { errors: [`Book ${key} is ${book.status}; only inventory books can be put on sale.`] }
  const slot = /^\d+$/.test(slotText.trim()) ? Number(slotText.trim()) : NaN
  if (!Number.isSafeInteger(slot) || slot < 1 || slot > LOCATION_LIMITS[kind])
    return { errors: [`Slot must be a whole number from 1 to ${LOCATION_LIMITS[kind]} for ${kind}.`] }
  const holder = books.find((b) => b.status === 'active' && b.location?.kind === kind && b.location.slot === slot)
  if (holder)
    return { errors: [`${locationLabel({ kind, slot })} is occupied by book ${bookKey(holder)}.`] }
  return {
    books: books.map((b) => b === book ? {
      ...b, status: 'active' as const, location: { kind, slot }, activatedDate: date,
      startingTicket: b.receivedTicket, currentTicket: b.receivedTicket,
    } : b),
  }
}
