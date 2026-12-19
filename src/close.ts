// Day close. The hard gate story 5 deliberately was not: every book that
// must be accounted for that calendar day needs a sale record dated that
// day, from any shift, and there is no submit-anyway. Instant sales are
// derived from history, never typed. Money is integer cents everywhere.
import { bookKey, loadBooks, type Book } from './books'
import { backupRaw, formatCents, loadGames, parseAmountToCents, type StorageLike } from './games'
import { finalSalesFor, isRealDate, loadDraft, loadSales, sameEntry, type SaleEntry, type SalesDraft } from './sales'

export interface DayClose {
  date: string
  instantSalesCents: number
  instantTickets: number
  onlineSalesCents: number
  onlineCancelsCents: number
  onlinePayoutsCents: number
  instantPayoutsCents: number
  netCents: number
}

export interface DayCloseInput {
  date: string
  onlineSales: string
  onlineCancels: string
  onlinePayouts: string
  instantPayouts: string
}

const STORAGE_KEY = 'storeops.closes.v1'
// A typed daily figure above $1,000,000 is a typo, not a store day.
const MAX_AMOUNT_CENTS = 100_000_000
const MAX_TICKETS = 1_000_000

/**
 * Unresolved on date D: currently active, activated on or before D (a
 * missing or invalid activation date is no excuse), and no sale record dated D.
 * A zero-sale scan or an earlier shift's record resolves; older and
 * future-dated records do not. Activated after D was not on sale on D;
 * inventory books never block; completed books are judged separately by
 * completedBookIssues (a book completed after D is not silently resolved).
 * Story 10 expiry must revisit this.
 */
export function unresolvedBooks(books: Book[], sales: SaleEntry[], date: string): Book[] {
  const counted = new Set(sales.filter((e) => e.date === date).map(bookKey))
  return books.filter((b) => b.status === 'active' &&
    (b.activatedDate === undefined || !isRealDate(b.activatedDate) || b.activatedDate <= date) && !counted.has(bookKey(b)))
}

/** Instant sales for D from history: scans and final sales, IDs once. */
export function instantTotal(sales: SaleEntry[], date: string): { tickets: number; cents: number } {
  const ids = new Set<string>()
  return sales
    .filter((e) => e.date === date && !ids.has(e.id) && ids.add(e.id))
    .reduce((t, e) => ({ tickets: t.tickets + e.sold, cents: t.cents + e.amountCents }),
      { tickets: 0, cents: 0 })
}

/**
 * Daily net = instant + online sales - cancels - online payouts - instant
 * payouts. Cancels subtract: a cancelled ticket is money handed back. If
 * the terminal report already nets cancels out of online sales, this
 * double-subtracts — Sid to confirm against his report (PLAN, story 6).
 */
export function dailyNetCents(c: Omit<DayClose, 'date' | 'instantTickets' | 'netCents'>): number {
  return c.instantSalesCents + c.onlineSalesCents - c.onlineCancelsCents -
    c.onlinePayoutsCents - c.instantPayoutsCents
}

/** Legit but never silent: big winners, cancels of earlier tickets. */
export function closeWarnings(c: DayClose): string[] {
  const warnings: string[] = []
  if (c.onlineCancelsCents > c.onlineSalesCents)
    warnings.push(`Online cancels (${formatCents(c.onlineCancelsCents)}) exceed online sales ` +
      `(${formatCents(c.onlineSalesCents)}). That can be real (tickets sold earlier) — check it.`)
  if (c.instantPayoutsCents > c.instantSalesCents)
    warnings.push(`Instant payouts (${formatCents(c.instantPayoutsCents)}) exceed instant sales ` +
      `(${formatCents(c.instantSalesCents)}). That can be a big winner — check it.`)
  if (c.onlinePayoutsCents + c.onlineCancelsCents > c.onlineSalesCents)
    warnings.push(`Online payouts plus cancels (${formatCents(c.onlinePayoutsCents + c.onlineCancelsCents)}) ` +
      `exceed online sales (${formatCents(c.onlineSalesCents)}). That can be real — check it.`)
  if (c.netCents < 0)
    warnings.push(`Daily net is negative (${formatCents(c.netCents)}): payouts and cancels ` +
      'exceed sales. That can be a big winner — check it.')
  return warnings
}

/**
 * Completed books with no record dated D. Completed on/before D is resolved
 * (its final sale is in that day's history). Completed AFTER D must not be
 * silent — D may be missing tickets sold before the final sale, and the
 * date rules forbid backdating an entry now — but must not make D
 * unclosable forever either: an explicit warning naming the book and its
 * final sale date, closed only by "Confirm close with warnings". A
 * completed book with no completed final sale in history is damaged data
 * and blocks. Books activated after D were not on sale on D.
 */
export function completedBookIssues(books: Book[], sales: SaleEntry[], date: string):
  { late: { key: string; finalDate: string }[]; warnings: string[]; errors: string[] } {
  const late: { key: string; finalDate: string }[] = [], warnings: string[] = [], errors: string[] = []
  for (const b of books) {
    if (b.status !== 'completed') continue
    if (b.activatedDate && isRealDate(b.activatedDate) && b.activatedDate > date) continue
    const mine = sales.filter((e) => bookKey(e) === bookKey(b))
    // Finals are validated even when a record dated D exists: a scan on D
    // must not launder a completed book with no final sale, or two. Both
    // final kinds (sold out, whole-book sale) end a book alike. Rows are
    // counted by ID -- duplicate-ID rows in storage are damaged data
    // (damagedDataError) before this runs on stored figures, and one ID
    // is one record, never two sales.
    const finals = finalSalesFor(mine, bookKey(b))
    if (finals.length !== 1) {
      errors.push(`Book ${bookKey(b)} is completed but has ${finals.length} completed final ` +
        'sale(s) in history — damaged data. Nothing was closed; repair the stored data first.')
    } else if (mine.some((e) => e.date === date)) continue // one final, counted on D
    else if (finals[0].date > date) {
      late.push({ key: bookKey(b), finalDate: finals[0].date })
      warnings.push(`Book ${bookKey(b)} has no sale record dated ${date} and was completed ` +
        `on ${finals[0].date} (its final sale). Tickets it sold before then may be missing ` +
        `from ${date}; confirm only if ${date} is right without it.`)
    } // final on/before D: resolved by that history
  }
  return { late, warnings, errors }
}

/**
 * An active book that already has a final sale is a half-finished save
 * (the sale recorded, the book update failed) or damaged data. It blocks
 * every close visibly: its final-sale money is in history, yet it still
 * holds a location and still demands counting. The way out is recovery
 * in Book sale, which completes it from the recorded entry with no new
 * money -- never a new scan, and never closing around it.
 */
export function activeBookFinalErrors(books: Book[], sales: SaleEntry[]): string[] {
  const errors: string[] = []
  for (const b of books.filter((x) => x.status === 'active')) {
    const finals = finalSalesFor(sales, bookKey(b))
    if (finals.length === 1)
      errors.push(`Book ${bookKey(b)} is still active but already has a final sale in history ` +
        `(${finals[0].date}, ${formatCents(finals[0].amountCents)}). This day cannot close ` +
        'until it is finished: use Finish recorded sale in Book sale — it completes the ' +
        'book and frees its location with no new money.')
    else if (finals.length > 1)
      errors.push(`Book ${bookKey(b)} is still active but has ${finals.length} final sales ` +
        'in history — damaged data. This day cannot close; repair the stored data first.')
  }
  return errors
}

/** Day history that cannot be trusted blocks the close, visibly. */
export function dayHistoryErrors(books: Book[], sales: SaleEntry[], date: string): string[] {
  const day = sales.filter((e) => e.date === date)
  const errors: string[] = []
  const known = new Set(books.map(bookKey))
  for (const e of day) {
    if (!known.has(bookKey(e)))
      errors.push(`Sale record ${e.id} dated ${date} is for unknown book ${bookKey(e)} — damaged data.`)
    const dup = day.find((o) => o !== e && o.id === e.id && !sameEntry(o, e))
    if (dup && !errors.some((m) => m.includes(`entry ID ${e.id} `)))
      errors.push(`Sale entry ID ${e.id} appears on ${date} with different numbers — damaged data.`)
  }
  for (let i = 0; i < day.length; i++) for (let j = i + 1; j < day.length; j++) {
    const a = day[i], b = day[j]
    // An identical duplicate ID is a retry (counted once), not an overlap.
    if (a.id === b.id && sameEntry(a, b)) continue
    if (bookKey(a) === bookKey(b) && a.sold > 0 && b.sold > 0 &&
        a.lastTicket < b.currentTicket && b.lastTicket < a.currentTicket)
      errors.push(`Sale records for ${bookKey(a)} dated ${date} overlap ` +
        `(${a.lastTicket}-${a.currentTicket} and ${b.lastTicket}-${b.currentTicket}); ` +
        'those tickets would be counted twice — damaged data.')
  }
  return errors
}

/**
 * Everything a close click is approving, as one comparable string: date,
 * typed amounts, derived instant cents/tickets, the day's records,
 * unresolved keys, late/damaged completed books, and closed dates. If
 * fresh storage differs from what was displayed (or from what a warning
 * confirmation saw), the click closes nothing and the screen refreshes.
 */
export function closeSnapshot(books: Book[], sales: SaleEntry[], closes: DayClose[],
  input: DayCloseInput): string {
  const issues = completedBookIssues(books, sales, input.date)
  return JSON.stringify({ input, instant: instantTotal(sales, input.date),
    day: sales.filter((e) => e.date === input.date).map((e) => JSON.stringify(e)).sort(),
    unresolved: unresolvedBooks(books, sales, input.date).map(bookKey).sort(),
    late: issues.late, completedErrors: issues.errors,
    activeFinals: activeBookFinalErrors(books, sales),
    closedDates: closes.map((c) => c.date).sort() })
}

/**
 * Fail closed on damaged storage. The loaders drop what they cannot trust
 * (backing the raw up first), which is right for display but wrong for
 * money: a dropped sale/close/book/draft row must block a close or a sales
 * submit instead of quietly changing the figures. Returns a visible
 * reason, or null when every raw key parses and survives loading whole.
 */
export function damagedDataError(storage: StorageLike): string | null {
  const arrays: [string, string, () => number][] = [
    ['books', 'storeops.books.v1', () => loadBooks(storage).length],
    ['sales', 'storeops.sales.v1', () => loadSales(storage).length],
    ['closes', STORAGE_KEY, () => loadCloses(storage).length],
  ]
  const bad: string[] = []
  for (const [name, key, loaded] of arrays) {
    let raw: string | null
    try { raw = storage.getItem(key) } catch { bad.push(name); continue }
    if (raw === null) continue
    let parsed: unknown
    try { parsed = JSON.parse(raw) } catch { loaded(); bad.push(name); continue }
    if (!Array.isArray(parsed) || loaded() !== parsed.length) bad.push(name)
  }
  // Games, with first-run care: an absent key with no books is a fresh
  // install, and loadGames seeds the samples. An absent key once books
  // exist means the games those books price from were wiped -- damaged,
  // and never silently reseeded with samples. Duplicates (1975 and 01975
  // are one game) and invalid rows drop in the loader, so the row count
  // catches them like every other array.
  let gamesRaw: string | null = null
  try { gamesRaw = storage.getItem('storeops.games.v1') } catch { bad.push('games') }
  if (gamesRaw === null) {
    if (!bad.includes('games')) {
      if (loadBooks(storage).length) bad.push('games')
      else loadGames(storage) // first run: seed the samples
    }
  } else {
    let parsed: unknown
    try { parsed = JSON.parse(gamesRaw) } catch { parsed = undefined }
    const loaded = loadGames(storage).length // backs the raw up if it drops anything
    if (!Array.isArray(parsed) || loaded !== parsed.length) bad.push('games')
  }
  let draftRaw: string | null = null
  try { draftRaw = storage.getItem('storeops.sales.v1.draft') } catch { bad.push('sales draft') }
  if (draftRaw !== null && draftRaw !== 'null') {
    let parsed: unknown
    try { parsed = JSON.parse(draftRaw) } catch { parsed = undefined }
    const draft = loadDraft(storage) // backs the raw up if it drops anything
    const rows = (parsed as { entries?: unknown } | null)?.entries
    if (!draft || !Array.isArray(rows) || draft.entries.length !== rows.length) bad.push('sales draft')
  }
  return bad.length
    ? `Stored data is damaged (${bad.join(', ')}: unparseable, not the expected shape, or ` +
      'records were dropped as untrustworthy). Nothing was saved or closed — the raw data ' +
      'is kept under its .backup keys; repair or restore it before entering money.'
    : null
}

export function isClosed(closes: DayClose[], date: string): boolean {
  return closes.some((c) => c.date === date)
}

const FIELDS = [
  ['onlineSales', 'onlineSalesCents', 'Online sales'],
  ['onlineCancels', 'onlineCancelsCents', 'Online cancels'],
  ['onlinePayouts', 'onlinePayoutsCents', 'Online payouts'],
  ['instantPayouts', 'instantPayoutsCents', 'Instant payouts'],
] as const

/**
 * Decide a close from data the caller loaded fresh. Errors block outright;
 * warnings come back unclosed until the caller re-asks with `confirmed`.
 */
export function closeDay(args: {
  books: Book[]; sales: SaleEntry[]; closes: DayClose[]; draft: SalesDraft | null
  input: DayCloseInput; today: string; confirmed?: boolean
}): { close: DayClose } | { errors: string[] } | { warnings: string[] } {
  const { books, sales, closes, draft, input, today } = args
  if (!isRealDate(input.date)) return { errors: ['Pick a real date to close.'] }
  const errors: string[] = []
  if (input.date > today) errors.push(`${input.date} is in the future; a day that has not happened cannot close.`)
  if (isClosed(closes, input.date)) errors.push(`${input.date} is already closed and locked.`)
  if (draft?.date === input.date)
    errors.push(`There is an unsubmitted sales draft for ${input.date}. Submit or clear it in ` +
      'Sales entry first, or the instant total would miss counted money.')
  const unresolved = unresolvedBooks(books, sales, input.date)
  if (unresolved.length)
    errors.push(`Cannot close: ${unresolved.length} active book(s) unresolved on ${input.date}: ` +
      `${unresolved.map(bookKey).join(', ')}. Count each one in Sales entry ` +
      '(a zero-sale scan counts) — a day close has no submit-anyway.')
  const completed = completedBookIssues(books, sales, input.date)
  errors.push(...completed.errors, ...activeBookFinalErrors(books, sales),
    ...dayHistoryErrors(books, sales, input.date))
  const amounts = {} as Record<(typeof FIELDS)[number][1], number>
  for (const [field, cents, label] of FIELDS) {
    const value = parseAmountToCents(input[field])
    if (value === null || value > MAX_AMOUNT_CENTS)
      errors.push(`${label} must be an amount like 0, 100, or 100.00 (not negative, at most 2 decimals, at most $1,000,000).`)
    else amounts[cents] = value
  }
  const instant = instantTotal(sales, input.date)
  if (!Number.isSafeInteger(instant.cents) || !Number.isSafeInteger(instant.tickets) ||
      instant.cents < 0 || instant.cents > MAX_AMOUNT_CENTS || instant.tickets > MAX_TICKETS)
    errors.push(`Instant sales derived from ${input.date} (${instant.cents} cents, ` +
      `${instant.tickets} tickets) are implausible (at most $1,000,000) — damaged data.`)
  if (errors.length) return { errors }
  const figures = { instantSalesCents: instant.cents, ...amounts }
  const close: DayClose = { date: input.date, instantTickets: instant.tickets,
    ...figures, netCents: dailyNetCents(figures) }
  if (!Number.isSafeInteger(close.netCents) || Math.abs(close.netCents) > 4 * MAX_AMOUNT_CENTS)
    return { errors: ['Daily net is implausible — damaged data. Nothing was closed.'] }
  const warnings = [...closeWarnings(close), ...completed.warnings]
  return warnings.length && !args.confirmed ? { warnings } : { close }
}

function isClose(v: unknown): v is DayClose {
  if (typeof v !== 'object' || v === null) return false
  const c = v as Record<string, unknown>
  const amounts = [c.instantSalesCents, c.onlineSalesCents, c.onlineCancelsCents,
    c.onlinePayoutsCents, c.instantPayoutsCents]
  return typeof c.date === 'string' && isRealDate(c.date) &&
    amounts.every((n) => Number.isSafeInteger(n) && (n as number) >= 0 && (n as number) <= MAX_AMOUNT_CENTS) &&
    Number.isSafeInteger(c.instantTickets) && (c.instantTickets as number) >= 0 &&
    (c.instantTickets as number) <= MAX_TICKETS &&
    Number.isSafeInteger(c.netCents) &&
    c.netCents === dailyNetCents(c as unknown as DayClose)
}

export function loadCloses(storage: StorageLike): DayClose[] {
  let raw: string | null
  try { raw = storage.getItem(STORAGE_KEY) } catch { return [] }
  if (raw === null) return []
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { backup(storage, raw); return [] }
  if (!Array.isArray(parsed)) { backup(storage, raw); return [] }
  // First record per date wins: a closed day is locked, so a later record
  // for the same date is corruption, not an edit.
  const dates = new Set<string>()
  const closes = parsed.filter((v): v is DayClose =>
    isClose(v) && !dates.has(v.date) && !!dates.add(v.date))
    .map((c) => ({ date: c.date, instantSalesCents: c.instantSalesCents,
      instantTickets: c.instantTickets, onlineSalesCents: c.onlineSalesCents,
      onlineCancelsCents: c.onlineCancelsCents, onlinePayoutsCents: c.onlinePayoutsCents,
      instantPayoutsCents: c.instantPayoutsCents, netCents: c.netCents }))
  if (closes.length !== parsed.length) backup(storage, raw)
  return closes
}

function backup(storage: StorageLike, raw: string): void { backupRaw(storage, STORAGE_KEY, raw) }

export function saveCloses(storage: StorageLike, closes: DayClose[]): boolean {
  try { storage.setItem(STORAGE_KEY, JSON.stringify(closes)); return true } catch { return false }
}

/** Idempotent: a retried close never replaces the locked record. */
export function appendClose(closes: DayClose[], close: DayClose): DayClose[] {
  return isClosed(closes, close.date) ? closes : [...closes, close]
}

/**
 * Re-load closes immediately before saving: if another tab changed them
 * since the decision, abort instead of overwriting its record. Sequential
 * tabs are covered; truly simultaneous tabs are not atomic in localStorage
 * (deferred, PLAN) — no lock is pretended here.
 */
export function appendCloseFresh(storage: StorageLike, expected: DayClose[], close: DayClose):
  { closes: DayClose[] } | { error: string } {
  const current = loadCloses(storage)
  if (JSON.stringify(current) !== JSON.stringify(expected))
    return { error: 'Closed days changed in another tab since this close was checked. ' +
      'Nothing was saved; list refreshed — review, then close again.' }
  const closes = appendClose(current, close)
  return saveCloses(storage, closes) ? { closes }
    : { error: 'Could not save — storage unavailable or full. The day is not closed.' }
}
