import { useRef, useState } from 'react'
import { bookKey, findGame, loadBooks, localToday, locationLabel, saveBooks, type Book } from './books'
import { damagedDataError, isClosed, loadCloses } from './close'
import { formatCents, loadGames } from './games'
import {
  appendSales, commitSales, entryDateError, historyConflict, loadDraft, loadSales, markCompleted,
  recordSale, saveDraft, saveSales, scanSale,
  sessionTotal,
  unscannedBooks, type SaleEntry,
} from './sales'
import { appStorage } from './storage'

const pad = (n: number) => String(n).padStart(3, '0')

export default function SalesView() {
  const [books, setBooks] = useState<Book[]>(() => loadBooks(appStorage))
  const [games, setGames] = useState(() => loadGames(appStorage))
  const [draft] = useState(() => loadDraft(appStorage))
  const [entries, setEntries] = useState<SaleEntry[]>(draft?.entries ?? [])
  const [date, setDate] = useState(draft?.date ?? localToday())
  const [sessionId, setSessionId] = useState(() => draft?.sessionId ?? `s${Date.now()}-${Math.random()}`)
  // Checked before any draft save can run: damaged raw data is never
  // overwritten by this screen, and money entry/submit fail closed on it.
  const [damaged] = useState(() => damagedDataError(appStorage))

  const [draftError, setDraftError] = useState('')
  // An unsubmitted count survives view switches and reloads: every change
  // to it (scan, remove, submit, date) saves the draft in the handler that
  // made it -- no effect, so merely opening this screen rewrites nothing.
  // If a save fails (full/unavailable storage, desktop file cap), that
  // stays on screen until one succeeds: never a count thought to be safe.
  function persistDraft(next: SaleEntry[], d = date, s = sessionId) {
    if (damaged) return
    setDraftError(saveDraft(appStorage, next.length ? { date: d, sessionId: s, entries: next } : null)
      ? '' : 'The sales draft could not be saved — storage unavailable or full. ' +
        'Unsubmitted scans on this screen may be lost if the app closes; submit or fix storage first.')
  }
  function updateEntries(next: SaleEntry[]) { setEntries(next); persistDraft(next) }
  const [barcode, setBarcode] = useState('')
  const [errors, setErrors] = useState<string[]>(damaged ? [damaged] : [])
  const [notice, setNotice] = useState('')
  const [manualKey, setManualKey] = useState('')
  const [manualTicket, setManualTicket] = useState('')
  const [reminderTickets, setReminderTickets] = useState<Record<string, string>>({})
  const inputRef = useRef<HTMLInputElement>(null)

  // A closed day is locked (story 6): checked from fresh storage at entry
  // time and again at Submit, so a draft restored after another tab closed
  // the day cannot commit money into it.
  function locked(): boolean {
    const bad = damaged ?? damagedDataError(appStorage)
    if (bad) {
      setNotice('')
      setErrors([bad])
      return true
    }
    if (!isClosed(loadCloses(appStorage), date)) return false
    setNotice('')
    setErrors([`${date} is closed and locked. Sales can no longer be entered into this day.`])
    return true
  }

  // Fresh history + today for the sale-date rules at entry time.
  const dateCtx = () => ({ today: localToday(), history: loadSales(appStorage) })

  function accept(result: ReturnType<typeof scanSale>) {
    if (locked()) return
    if ('errors' in result) {
      setErrors(result.errors)
      setNotice('')
      inputRef.current?.select()
      return
    }
    updateEntries(result.entries)
    setErrors([])
    setNotice(result.entry.kind === 'completed'
      ? `${bookKey(result.entry)} marked completed: ${result.entry.sold} sold, ` +
        `${formatCents(result.entry.amountCents)} final sale — takes effect on Submit`
      : `${bookKey(result.entry)} ${result.updated ? 'updated' : 'recorded'}: ` +
        `${result.entry.sold} sold, ${formatCents(result.entry.amountCents)}`)
    setBarcode('')
    setManualTicket('')
    setReminderTickets((t) => ({ ...t, [bookKey(result.entry)]: '' }))
    inputRef.current?.focus()
  }

  function submit() {
    if (locked()) return
    if (!entries.length) {
      setErrors(['Nothing to submit — scan at least one book first.'])
      return
    }
    const current = loadBooks(appStorage)
    const freshGames = loadGames(appStorage)
    // Every abort below refreshes books and games, so the screen the user
    // re-checks (and any re-scan) is the current one, not the stale one.
    const abort = (message: string) => {
      setBooks(current)
      setGames(freshGames)
      setNotice('')
      setErrors([message])
    }
    // A book changed in another tab since scanning must not be silently overwritten.
    const stale = entries.find((e) => {
      const b = current.find((x) => bookKey(x) === bookKey(e))
      return !b || b.status !== 'active' || (b.currentTicket ?? b.receivedTicket) !== e.lastTicket
    })
    if (stale) {
      abort(`Book ${bookKey(stale)} changed since it was scanned. List refreshed; re-check this session.`)
      return
    }
    // The acknowledgement was for the unscanned books on screen. If the
    // fresh set differs at all -- a book activated in another tab, one
    // completed there, even a same-size swap -- that click never saw this
    // list, so nothing submits until the refreshed list is acknowledged.
    const shown = unscannedBooks(books, entries).map(bookKey).sort()
    const fresh = unscannedBooks(current, entries)
    if (shown.join() !== fresh.map(bookKey).sort().join()) {
      abort(`Active books changed since this list was shown: now ${fresh.length} unscanned` +
        `${fresh.length ? ` (${fresh.map(bookKey).join(', ')})` : ''}. Nothing was submitted; ` +
        'list refreshed — review the unscanned books, then submit again if you still want to.')
      return
    }
    // Price and book size: a game edited since counting must not commit a
    // scan past the ending or a final sale to the wrong ending.
    const changed = entries.find((e) => {
      const g = findGame(freshGames, e.gameNumber)
      return !g || g.priceCents !== e.priceCents ||
        (e.kind === 'completed' ? e.currentTicket !== g.ticketsPerBook : e.currentTicket >= g.ticketsPerBook)
    })
    if (changed) {
      abort(`Game ${changed.gameNumber} price or book size changed since counting. Remove that entry and re-check it.`)
      return
    }
    const history = loadSales(appStorage)
    // Date rules again from fresh books/history: a restored or stale draft
    // cannot commit a future, pre-activation, or backdated sale.
    for (const e of entries) {
      const b = current.find((x) => bookKey(x) === bookKey(e))
      const dateError = b && entryDateError(b, e.date, { today: localToday(), history })
      if (dateError) {
        abort(`${dateError} Nothing was submitted.`)
        return
      }
    }
    const conflict = historyConflict(history, entries)
    if (conflict) {
      abort(conflict)
      return
    }
    const nextBooks = commitSales(current, entries)
    if (!saveSales(appStorage, appendSales(history, entries)) ||
        !saveBooks(appStorage, nextBooks)) {
      setErrors(['Could not save — storage unavailable or full.'])
      return
    }
    setBooks(nextBooks)
    setEntries([])
    const nextSession = `s${Date.now()}-${Math.random()}`
    setSessionId(nextSession)
    persistDraft([], date, nextSession)
    setErrors([])
    setNotice('Sales submitted.')
  }

  const open = books.filter((b) => b.status === 'active')
  // Entries whose book left the active list (completed/removed in another
  // tab, or a restored draft) have no table row. They must still be visible
  // and removable, or one orphan blocks the session, the date, and Submit.
  const orphans = entries.filter((e) => !open.some((b) => bookKey(b) === bookKey(e)))
  const unscanned = unscannedBooks(books, entries)
  const total = sessionTotal(entries)

  return (
    <section className="screen screen--red">
      <h2>Sales entry</h2>
      <div className="panel scan-panel">
      <label className="date-field">
        Date
        <input type="date" value={date} disabled={entries.length > 0}
          onChange={(e) => { setDate(e.target.value); persistDraft(entries, e.target.value) }} />
      </label>
      <form className="scan-form" onSubmit={(e) => { e.preventDefault(); accept(scanSale(books, games, entries, barcode, date, sessionId, dateCtx())) }} noValidate>
        <label>
          Ticket barcode
          <input value={barcode} autoFocus ref={inputRef} maxLength={24}
            onChange={(e) => setBarcode(e.target.value)} placeholder="1975-111222-039" />
        </label>
        <button className="btn btn--teal btn--big" type="submit">Scan</button>
      </form>
      </div>
      <form className="panel form-grid manual-form" onSubmit={(e) => { e.preventDefault(); accept(recordSale(books, games, entries, manualKey, manualTicket, date, sessionId, dateCtx())) }} noValidate>
        <label>
          Find book
          <select value={manualKey} onChange={(e) => setManualKey(e.target.value)}>
            <option value="">Choose a book…</option>
            {open.map((b) => (
              <option key={bookKey(b)} value={bookKey(b)}>
                {b.gameNumber} · {findGame(games, b.gameNumber)?.name ?? '?'} · serial {b.serial.slice(0, 3)} {b.serial.slice(3)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Current ticket
          <input value={manualTicket} maxLength={3} onChange={(e) => setManualTicket(e.target.value)} />
        </label>
        <button className="btn btn--quiet" type="submit">Record</button>
      </form>
      {errors.length > 0 && (
        <div role="alert">{errors.map((err) => <p key={err}>{err}</p>)}</div>
      )}
      {draftError && <p role="alert">{draftError}</p>}
      {notice && <p className="notice">{notice}</p>}
      <div className="table-wrap"><table className="sales-table">
        <thead>
          <tr><th>GAME#</th><th>NAME</th><th>$VALUE</th><th>SERIAL#</th><th>LAST#</th><th>CURRENT#</th><th>SOLD#</th><th></th></tr>
        </thead>
        <tbody>
          {open.map((b) => {
            const e = entries.find((x) => bookKey(x) === bookKey(b))
            const game = findGame(games, b.gameNumber)
            return (
              <tr key={bookKey(b)}>
                <td>{b.gameNumber}</td>
                <td>{game?.name ?? '?'}</td>
                <td>{game ? formatCents(game.priceCents) : '?'}</td>
                <td>{b.serial}</td>
                <td>{bookKey(b)}-{pad(b.currentTicket ?? b.receivedTicket)}</td>
                <td>{e ? `${pad(e.currentTicket)}${e.kind === 'completed' ? ' (completed)' : ''}` : ''}</td>
                <td>{e ? e.sold : ''}</td>
                <td>{e && <button className="btn btn--danger" type="button" onClick={() => updateEntries(entries.filter((x) => x !== e))}>Remove {b.serial} · {bookKey(b)}</button>}</td>
              </tr>
            )
          })}
        </tbody>
      </table></div>
      {orphans.length > 0 && (
        <section className="panel panel--alert">
          <h3>Entries whose book is no longer active ({orphans.length})</h3>
          <p>These were counted this session, but the book is no longer on
            sale, so they cannot be submitted. Remove each one to continue.</p>
          <ul className="cards">
            {orphans.map((e) => (
              <li key={e.id}>
                <span>{bookKey(e)} · {e.kind === 'completed' ? 'completed' : 'scan'} ·{' '}
                  {pad(e.lastTicket)} to {pad(e.currentTicket)} · {e.sold} sold,{' '}
                  {formatCents(e.amountCents)}</span>{' '}
                <button className="btn btn--danger" type="button"
                  onClick={() => updateEntries(entries.filter((x) => x !== e))}>
                  Remove {e.serial} · {bookKey(e)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {unscanned.length > 0 && (
        <section className="panel panel--warn">
          <h3>Evaluate entries — unscanned books ({unscanned.length})</h3>
          <p>Active books not counted in this session. Count each one, mark it
            completed, or choose to submit without it.</p>
          <ul className="cards">
            {unscanned.map((b) => (
              <li key={bookKey(b)}>
                <span>{bookKey(b)} · {findGame(games, b.gameNumber)?.name ?? '?'} ·{' '}
                  {locationLabel(b.location)} · last {pad(b.currentTicket ?? b.receivedTicket)}</span>
                <form onSubmit={(e) => { e.preventDefault()
                  accept(recordSale(books, games, entries, bookKey(b), reminderTickets[bookKey(b)] ?? '', date, sessionId, dateCtx())) }} noValidate>
                  <label>
                    Ticket # for {b.serial} · {bookKey(b)}
                    <input value={reminderTickets[bookKey(b)] ?? ''} maxLength={3}
                      onChange={(e) => setReminderTickets((t) => ({ ...t, [bookKey(b)]: e.target.value }))} />
                  </label>
                  <button className="btn btn--quiet" type="submit">Count {b.serial} · {bookKey(b)}</button>
                </form>
                <button className="btn btn--danger" type="button"
                  onClick={() => accept(markCompleted(books, games, entries, bookKey(b), date, sessionId, dateCtx()))}>
                  Mark completed {b.serial} · {bookKey(b)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="totals-panel">
      <p className="stat">Open books: {open.length} · Not scanned yet: {unscanned.length}</p>
      <p className="register-total">Register total: {formatCents(total.cents)} ({total.tickets} tickets)</p>
      {/* A partial count is never submitted silently: the button says so. */}
      <button className="btn btn--green btn--submit" type="button" onClick={submit}>
        {entries.length > 0 && unscanned.length > 0 ? `Submit anyway — ${unscanned.length} unscanned` : 'Submit'}
      </button>
      </div>
    </section>
  )
}
