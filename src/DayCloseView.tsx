import { useState } from 'react'
import { bookKey, loadBooks, localToday, locationLabel } from './books'
import {
  activeBookFinalErrors, appendCloseFresh, closeDay, closeSnapshot, dailyNetCents,
  damagedDataError, instantTotal,
  loadCloses, unresolvedBooks,
  type DayClose, type DayCloseInput,
} from './close'
import { formatCents, parseAmountToCents } from './games'
import { isRealDate, loadDraft, loadSales } from './sales'
import { appStorage } from './storage'

const FIELDS = [
  ['onlineSales', 'onlineSalesCents', 'Online sales ($)'],
  ['onlineCancels', 'onlineCancelsCents', 'Online cancels ($)'],
  ['onlinePayouts', 'onlinePayoutsCents', 'Online payouts ($)'],
  ['instantPayouts', 'instantPayoutsCents', 'Instant payouts ($)'],
] as const
type Amounts = Record<(typeof FIELDS)[number][0], string>

const centsText = (cents: number) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`
const freshData = () => ({ books: loadBooks(appStorage), sales: loadSales(appStorage),
  closes: loadCloses(appStorage), draft: loadDraft(appStorage) })

export default function DayCloseView() {
  const [data, setData] = useState(freshData)
  const [date, setDate] = useState(localToday())
  const [amounts, setAmounts] = useState<Amounts>({ onlineSales: '0.00', onlineCancels: '0.00',
    onlinePayouts: '0.00', instantPayouts: '0.00' })
  const [errors, setErrors] = useState<string[]>([])
  // A pending confirmation is bound to the full snapshot it warned about,
  // never just to warning text another day's figures could repeat.
  const [pending, setPending] = useState<{ warnings: string[]; snapshot: string } | null>(null)
  const warnings = pending?.warnings ?? []

  // Any change withdraws a pending warning confirmation: what was warned
  // about is no longer what would close.
  function change(next: () => void) {
    next()
    setErrors([])
    setPending(null)
  }

  function attempt(confirming = false) {
    const input: DayCloseInput = { date, ...amounts }
    // What this click is approving: the displayed figures, or for a
    // confirmation the exact snapshot that produced the warnings.
    const expected = confirming && pending ? pending.snapshot
      : closeSnapshot(data.books, data.sales, data.closes, input)
    // Damaged storage fails closed before any figure is trusted.
    const damaged = damagedDataError(appStorage)
    const fresh = freshData()
    setData(fresh)
    if (damaged) {
      setPending(null)
      setErrors([damaged])
      return
    }
    // Fresh storage must still be what was displayed: instant cents/tickets,
    // unresolved keys, typed amounts, the day's records. Another tab
    // counting a book (even a zero-sale resolve) refreshes and aborts —
    // the user reviews the new figures and clicks again.
    const snapshot = closeSnapshot(fresh.books, fresh.sales, fresh.closes, input)
    if (snapshot !== expected) {
      setPending(null)
      setErrors(['The figures changed since this screen was shown (another tab or session). ' +
        'Nothing was closed; the screen is refreshed — review the current figures, then close again.'])
      return
    }
    const result = closeDay({ ...fresh, input, today: localToday(), confirmed: confirming })
    if ('warnings' in result) {
      setErrors([])
      setPending({ warnings: result.warnings, snapshot })
      return
    }
    if ('errors' in result) {
      setPending(null)
      setErrors(result.errors)
      return
    }
    const saved = appendCloseFresh(appStorage, fresh.closes, result.close)
    if ('error' in saved) {
      setData(freshData())
      setPending(null)
      setErrors([saved.error])
      return
    }
    setData({ ...fresh, closes: saved.closes })
    setErrors([])
    setPending(null)
  }
  const closed: DayClose | undefined = data.closes.find((c) => c.date === date)
  const instant = closed
    ? { cents: closed.instantSalesCents, tickets: closed.instantTickets }
    : instantTotal(data.sales, date)
  const unresolved = !closed && isRealDate(date) ? unresolvedBooks(data.books, data.sales, date) : []
  const activeFinals = activeBookFinalErrors(data.books, data.sales)
  const parsed = FIELDS.map(([field]) => parseAmountToCents(amounts[field]))
  const net = closed ? closed.netCents
    : parsed.every((n) => n !== null)
      ? dailyNetCents({ instantSalesCents: instant.cents, onlineSalesCents: parsed[0] as number,
          onlineCancelsCents: parsed[1] as number, onlinePayoutsCents: parsed[2] as number,
          instantPayoutsCents: parsed[3] as number })
      : null

  return (
    <section className="screen screen--blue">
      <h2>Day close</h2>
      <label className="date-field">
        Date
        <input type="date" value={date} onChange={(e) => change(() => {
          setDate(e.target.value)
          // Typed amounts belong to the day they were typed for.
          setAmounts({ onlineSales: '0.00', onlineCancels: '0.00',
            onlinePayouts: '0.00', instantPayouts: '0.00' })
          setData(freshData())
        })} />
      </label>
      <p className="notice">Instant sales: {formatCents(instant.cents)} ({instant.tickets} tickets,
        derived from sale records dated {date} — never typed)</p>
      {unresolved.length > 0 && (
        <section className="panel panel--warn">
          <h3>Unresolved books ({unresolved.length})</h3>
          <p>Active books with no sale record dated {date}, from any shift.
            Count each one in Sales entry (a zero-sale scan counts). The day
            cannot close until this list is empty.</p>
          <ul>
            {unresolved.map((b) => (
              <li key={bookKey(b)}>{bookKey(b)} · {locationLabel(b.location)}</li>
            ))}
          </ul>
        </section>
      )}
      {activeFinals.length > 0 && (
        <section className="panel panel--alert">
          <h3>Recorded final sales to finish ({activeFinals.length})</h3>
          {activeFinals.map((m) => <p key={m}>{m}</p>)}
        </section>
      )}
      {closed && (
        <p>{closed.date} is already closed and locked. Net {formatCents(closed.netCents)}.
          Sales can no longer be entered into this day, and the record cannot be edited here.</p>
      )}
      <div className="panel form-grid amounts">
      {FIELDS.map(([field, cents, label]) => (
        <label key={field}>
          {label}
          <input value={closed ? centsText(closed[cents]) : amounts[field]} disabled={!!closed}
            inputMode="decimal" maxLength={12}
            onChange={(e) => change(() => setAmounts({ ...amounts, [field]: e.target.value }))} />
        </label>
      ))}
      </div>
      <div className="totals-panel">
      <p className="register-total">Daily net preview: {net === null ? '—' : formatCents(net)}</p>
      <p>Net = instant sales + online sales − online cancels − online payouts − instant payouts.</p>
      {errors.length > 0 && (
        <div role="alert">{errors.map((err) => <p key={err}>{err}</p>)}</div>
      )}
      {warnings.length > 0 && (
        <section>
          {warnings.map((w) => <p key={w}>Warning: {w}</p>)}
          <button className="btn btn--danger-solid" type="button" onClick={() => attempt(true)}>Confirm close with warnings</button>
        </section>
      )}
      {!closed && <button className="btn btn--blue btn--submit" type="button" onClick={() => attempt()}>Close day</button>}
      </div>
      {data.closes.length > 0 && (
        <section className="panel">
          <h3>Closed days</h3>
          <ul>
            {[...data.closes].sort((a, b) => b.date.localeCompare(a.date)).map((c) => (
              <li key={c.date}>{c.date} · net {formatCents(c.netCents)} · instant{' '}
                {formatCents(c.instantSalesCents)} ({c.instantTickets} tickets) · online{' '}
                {formatCents(c.onlineSalesCents)}</li>
            ))}
          </ul>
        </section>
      )}
    </section>
  )
}
