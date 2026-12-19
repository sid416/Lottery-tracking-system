// Game domain + localStorage repository. Money is integer cents everywhere;
// floats never represent dollars.

export interface Game {
  number: string
  name: string
  priceCents: number
  ticketsPerBook: number
}

export interface GameInput {
  number: string
  name: string
  price: string
  ticketsPerBook: string
}

export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

const STORAGE_KEY = 'storeops.games.v1'

// Clearly fictional first-run samples (sample numbers, sample names).
const SAMPLE_GAMES: Game[] = [
  { number: '90001', name: 'Sample Crossword', priceCents: 500, ticketsPerBook: 60 },
  { number: '90002', name: 'Sample Millions', priceCents: 1000, ticketsPerBook: 30 },
  { number: '90003', name: 'Sample Gold Rush', priceCents: 2000, ticketsPerBook: 20 },
]

/**
 * Parse dollars text ("5", "5.00", "0") to integer cents; null if negative,
 * malformed, or more than 2 decimals. The one money parser in the app.
 */
export function parseAmountToCents(text: string): number | null {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text.trim())
  if (!m) return null
  const cents = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || 0)
  return Number.isSafeInteger(cents) ? cents : null
}

/** A price is an amount that must be positive. */
export function parsePriceToCents(text: string): number | null {
  const cents = parseAmountToCents(text)
  return cents !== null && cents > 0 ? cents : null
}

/** Digits-only game number with printed leading zeros dropped (01975 -> 1975). */
export function normalizeGameNumber(text: string): string | null {
  const t = text.trim()
  if (!/^\d+$/.test(t)) return null
  return t.replace(/^0+(?=\d)/, '')
}

export function validateGame(
  input: GameInput,
  existing: Game[],
  editingNumber?: string,
): { game: Game } | { errors: string[] } {
  const errors: string[] = []
  const rawNumber = input.number.trim()
  const number = normalizeGameNumber(rawNumber) ?? ''
  const name = input.name.trim()
  if (!rawNumber) errors.push('Game number is required.')
  else if (!number) errors.push('Game number must be digits only.')
  else if (rawNumber.length > 10) errors.push('Game number is too long.')
  if (!name) errors.push('Name is required.')
  if (name.length > 80) errors.push('Name is too long.')
  if (number && existing.some((g) => normalizeGameNumber(g.number) === number && g.number !== editingNumber))
    errors.push(`Game ${number} already exists.`)
  const priceCents = parsePriceToCents(input.price)
  if (priceCents === null) errors.push('Price must be a positive amount like 5 or 5.00.')
  if (priceCents !== null && priceCents > 100_000) errors.push('Price is implausibly large.')
  const ticketsText = input.ticketsPerBook.trim()
  const ticketsPerBook = /^\d+$/.test(ticketsText) ? Number(ticketsText) : NaN
  if (!Number.isSafeInteger(ticketsPerBook) || ticketsPerBook <= 0 || ticketsPerBook > 1000)
    errors.push('Tickets per book must be a positive whole number.')
  if (errors.length || priceCents === null) return { errors }
  return { game: { number, name, priceCents, ticketsPerBook } }
}

export function sortedGames(games: Game[]): Game[] {
  return [...games].sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }))
}

function isGame(v: unknown): v is Game {
  if (typeof v !== 'object' || v === null) return false
  const g = v as Record<string, unknown>
  return (
    typeof g.number === 'string' && normalizeGameNumber(g.number) !== null && g.number.trim().length <= 10 &&
    typeof g.name === 'string' && g.name.trim().length > 0 && g.name.trim().length <= 80 &&
    Number.isSafeInteger(g.priceCents) && (g.priceCents as number) > 0 && (g.priceCents as number) <= 100_000 &&
    Number.isSafeInteger(g.ticketsPerBook) && (g.ticketsPerBook as number) > 0 && (g.ticketsPerBook as number) <= 1000
  )
}

export function loadGames(storage: StorageLike): Game[] {
  let raw: string | null
  try {
    raw = storage.getItem(STORAGE_KEY)
  } catch {
    return []
  }
  if (raw === null) {
    // First run only. Once books exist (or their key is unreadable), an
    // absent games key is wiped data, not a fresh install: seeding samples
    // here would hide it from damagedDataError and price real books from
    // fictional games. The books key is read raw -- books.ts imports this
    // file, so loadBooks cannot be called from here.
    let booksRaw: string | null = null
    try { booksRaw = storage.getItem('storeops.books.v1') } catch { /* unavailable */ }
    if (booksRaw !== null) {
      let books: unknown
      try { books = JSON.parse(booksRaw) } catch { books = undefined }
      if (!Array.isArray(books) || books.length) return []
    }
    saveGames(storage, SAMPLE_GAMES)
    return [...SAMPLE_GAMES]
  }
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
  const games: Game[] = []
  for (const v of parsed) {
    if (!isGame(v)) continue
    const g = { number: normalizeGameNumber(v.number) as string, name: v.name.trim(),
      priceCents: v.priceCents, ticketsPerBook: v.ticketsPerBook }
    if (seen.has(g.number)) continue
    seen.add(g.number)
    games.push(g)
  }
  if (games.length !== parsed.length) backup(storage, raw)
  return games
}

// Preserve unparseable/dropped data before any later save can overwrite it.
// The first damaged raw stays in `.backup`; a later, different one is not
// suppressed but kept in `.backup.latest` (first and latest both survive).
export function backupRaw(storage: StorageLike, key: string, raw: string): void {
  try {
    const first = storage.getItem(key + '.backup')
    if (first === null) storage.setItem(key + '.backup', raw)
    else if (first !== raw) storage.setItem(key + '.backup.latest', raw)
  } catch {
    /* storage unavailable; nothing else can be done */
  }
}
function backup(storage: StorageLike, raw: string): void { backupRaw(storage, STORAGE_KEY, raw) }

export function saveGames(storage: StorageLike, games: Game[]): boolean {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(games))
    return true
  } catch {
    return false
  }
}

export function formatCents(cents: number): string {
  const a = Math.abs(cents)
  return `${cents < 0 ? '-' : ''}$${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}`
}
