import { useEffect, useRef, useState } from 'react'
import { bookKey, findGame, loadBooks, localToday, saveBooks, type Book } from './books'
import { formatCents, loadGames } from './games'
import {
  appendSales, commitSales, loadDraft, loadSales, recordSale, saveDraft, saveSales, scanSale, sessionTotal,
  unscannedBooks, type SaleEntry,
} from './sales'

const pad = (n: number) => String(n).padStart(3, '0')

export default function SalesView() {
  const [books, setBooks] = useState<Book[]>(() => loadBooks(localStorage))
  const [games] = useState(() => loadGames(localStorage))
  const [draft] = useState(() => loadDraft(localStorage))
  const [entries, setEntries] = useState<SaleEntry[]>(draft?.entries ?? [])
  const [date, setDate] = useState(draft?.date ?? localToday())
  const [sessionId, setSessionId] = useState(() => draft?.sessionId ?? `s${Date.now()}-${Math.random()}`)

  // An unsubmitted count survives view switches and reloads.
  useEffect(() => {
    saveDraft(localStorage, entries.length ? { date, sessionId, entries } : null)
  }, [date, sessionId, entries])
  const [barcode, setBarcode] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  const [notice, setNotice] = useState('')
  const [manualKey, setManualKey] = useState('')
  const [manualTicket, setManualTicket] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  function accept(result: ReturnType<typeof scanSale>) {
    if ('errors' in result) {
      setErrors(result.errors)
      setNotice('')
      inputRef.current?.select()
      return
    }
    setEntries(result.entries)
    setErrors([])
    setNotice(`${bookKey(result.entry)} ${result.updated ? 'updated' : 'recorded'}: ` +
      `${result.entry.sold} sold, ${formatCents(result.entry.amountCents)}`)
    setBarcode('')
    setManualTicket('')
    inputRef.current?.focus()
  }

  function submit() {
    if (!entries.length) {
      setErrors(['Nothing to submit — scan at least one book first.'])
      return
    }
    const current = loadBooks(localStorage)
    // A book changed in another tab since scanning must not be silently overwritten.
    const stale = entries.find((e) => {
      const b = current.find((x) => bookKey(x) === bookKey(e))
      return !b || b.status !== 'active' || (b.currentTicket ?? b.receivedTicket) !== e.lastTicket
    })
    if (stale) {
      setBooks(current)
      setErrors([`Book ${bookKey(stale)} changed since it was scanned. List refreshed; re-check this session.`])
      return
    }
    const freshGames = loadGames(localStorage)
    const repriced = entries.find((e) => findGame(freshGames, e.gameNumber)?.priceCents !== e.priceCents)
    if (repriced) {
      setErrors([`Game ${repriced.gameNumber} price changed since scanning. Remove that entry and re-scan it.`])
      return
    }
    const nextBooks = commitSales(current, entries)
    if (!saveSales(localStorage, appendSales(loadSales(localStorage), entries)) ||
        !saveBooks(localStorage, nextBooks)) {
      setErrors(['Could not save — storage unavailable or full.'])
      return
    }
    setBooks(nextBooks)
    setEntries([])
    setSessionId(`s${Date.now()}-${Math.random()}`)
    setErrors([])
    setNotice('Sales submitted.')
  }

  const open = books.filter((b) => b.status === 'active')
  const total = sessionTotal(entries)

  return (
    <section>
      <h2>Sales entry</h2>
      <label>
        Date
        <input type="date" value={date} disabled={entries.length > 0}
          onChange={(e) => setDate(e.target.value)} />
      </label>
      <form onSubmit={(e) => { e.preventDefault(); accept(scanSale(books, games, entries, barcode, date, sessionId)) }} noValidate>
        <label>
          Ticket barcode
          <input value={barcode} autoFocus ref={inputRef} maxLength={24}
            onChange={(e) => setBarcode(e.target.value)} placeholder="1975-111222-039" />
        </label>
        <button type="submit">Scan</button>
      </form>
      <form onSubmit={(e) => { e.preventDefault(); accept(recordSale(books, games, entries, manualKey, manualTicket, date, sessionId)) }} noValidate>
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
        <button type="submit">Record</button>
      </form>
      {errors.length > 0 && (
        <div role="alert">{errors.map((err) => <p key={err}>{err}</p>)}</div>
      )}
      {notice && <p>{notice}</p>}
      <table>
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
                <td>{e ? pad(e.currentTicket) : ''}</td>
                <td>{e ? e.sold : ''}</td>
                <td>{e && <button type="button" onClick={() => setEntries(entries.filter((x) => x !== e))}>Remove {b.serial}</button>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p>Open books: {open.length} · Not scanned yet: {unscannedBooks(books, entries).length}</p>
      <p>Register total: {formatCents(total.cents)} ({total.tickets} tickets)</p>
      <button type="button" onClick={submit}>Submit</button>
    </section>
  )
}
