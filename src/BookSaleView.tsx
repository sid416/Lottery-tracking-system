import { useRef, useState } from 'react'
import { bookKey, findGame, localToday, locationLabel } from './books'
import {
  confirmBookSale, loadBookSaleData, quoteBookSale, quoteBookSaleFind, quoteBookSaleScan,
  searchActiveBooks,
  type BookSaleQuote,
} from './bookSale'
import { damagedDataError } from './close'
import { formatCents } from './games'
import { finalSalesFor } from './sales'
import { appStorage } from './storage'

const pad = (n: number) => String(n).padStart(3, '0')

export default function BookSaleView() {
  const [data, setData] = useState(() => loadBookSaleData(appStorage))
  const [date, setDate] = useState(localToday())
  const [barcode, setBarcode] = useState('')
  const [query, setQuery] = useState('')
  const [physicalTicket, setPhysicalTicket] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  const [notice, setNotice] = useState('')
  // The shown figures and the snapshot they came from; confirm approves
  // exactly this, and any input change withdraws it.
  const [pending, setPending] = useState<BookSaleQuote | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  function change(next: () => void) {
    next()
    setPending(null)
  }

  // Quoting always reads fresh storage: the screen's stale copy decides
  // nothing, and damaged data fails closed before any figure is shown.
  function quote(make: (fresh: ReturnType<typeof loadBookSaleData>) =>
    ReturnType<typeof quoteBookSale>) {
    const damaged = damagedDataError(appStorage)
    const fresh = loadBookSaleData(appStorage)
    setData(fresh)
    setNotice('')
    if (damaged) {
      setPending(null)
      setErrors([damaged])
      return
    }
    const result = make(fresh)
    if ('errors' in result) {
      setPending(null)
      setErrors(result.errors)
      inputRef.current?.select() // next scan overwrites, never appends
      return
    }
    setErrors([])
    setPending(result.quote)
  }

  function confirm() {
    if (!pending) return
    const recovery = pending.recovery
    const result = confirmBookSale(appStorage, pending, localToday())
    setData(loadBookSaleData(appStorage))
    setPending(null)
    if ('errors' in result) {
      setNotice('')
      setErrors(result.errors)
      return
    }
    setErrors([])
    setBarcode('')
    setPhysicalTicket('')
    setNotice(recovery
      ? `Recorded sale finished: ${bookKey(result.entry)} · ${result.entry.sold} tickets, ` +
        `${formatCents(result.entry.amountCents)} on ${result.entry.date} (already in history — ` +
        'no new money recorded). The book is completed and its location is free.'
      : `Book sale recorded: ${bookKey(result.entry)} · ${result.entry.sold} tickets, ` +
        `${formatCents(result.entry.amountCents)} on ${result.entry.date}. The book is completed ` +
        'and its location is free.')
    inputRef.current?.focus()
  }

  const results = searchActiveBooks(data.books, data.games, query)

  return (
    <section className="screen screen--coral">
      <h2>Book sale</h2>
      <p>Sell the whole remaining book in one action. Scan its current
        ticket, or use Find Ticket when the barcode will not read. Nothing
        is recorded until you confirm the figures.</p>
      <div className="panel scan-panel">
      <label className="date-field">
        Date
        <input type="date" value={date}
          onChange={(e) => change(() => { setDate(e.target.value); setData(loadBookSaleData(appStorage)) })} />
      </label>
      <form className="scan-form" onSubmit={(e) => { e.preventDefault()
        quote((fresh) => quoteBookSaleScan(fresh, barcode, date, localToday())) }} noValidate>
        <label>
          Ticket barcode
          <input value={barcode} autoFocus ref={inputRef} maxLength={24}
            onChange={(e) => change(() => setBarcode(e.target.value))} placeholder="1975-111222-039" />
        </label>
        <button className="btn btn--teal btn--big" type="submit">Scan book</button>
      </form>
      </div>
      <label>
        Find Ticket
        <input value={query} maxLength={40} placeholder="Game, serial, or name"
          onChange={(e) => change(() => setQuery(e.target.value))} />
      </label>
      <label>
        Physical current ticket
        <input value={physicalTicket} maxLength={3} placeholder="039"
          onChange={(e) => change(() => setPhysicalTicket(e.target.value))} />
      </label>
      <p>Find Ticket needs the current ticket printed on the physical book,
        typed above; it must match the records exactly, like a scan. A book
        whose final sale is already recorded needs no ticket — finishing it
        records no new money.</p>
      <section className="panel">
        <h3>Active books ({results.length})</h3>
        <ul className="book-list">
          {results.map((b) => {
            const recorded = finalSalesFor(data.sales, bookKey(b))[0]
            return (
              <li key={bookKey(b)}>
                {recorded ? (
                  <button className="book-pick" type="button"
                    onClick={() => quote((fresh) => quoteBookSale(fresh, bookKey(b), date, localToday()))}>
                    Finish recorded sale {bookKey(b)} ·{' '}
                    {findGame(data.games, b.gameNumber)?.name ?? '?'} · {locationLabel(b.location)} ·{' '}
                    final sale {recorded.date}, {formatCents(recorded.amountCents)} already in history
                  </button>
                ) : (
                  <button className="book-pick" type="button"
                    onClick={() => quote((fresh) =>
                      quoteBookSaleFind(fresh, bookKey(b), date, localToday(), physicalTicket))}>
                    Sell book {bookKey(b)} · {findGame(data.games, b.gameNumber)?.name ?? '?'} ·{' '}
                    {locationLabel(b.location)}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      </section>
      {errors.length > 0 && (
        <div role="alert">{errors.map((err) => <p key={err}>{err}</p>)}</div>
      )}
      {notice && <p className="notice">{notice}</p>}
      {pending && (
        <section className="panel panel--warn confirm-panel">
          <h3>{pending.recovery ? 'Finish recorded sale' : 'Confirm book sale'}</h3>
          <p>{bookKey(pending.book)} · {pending.game?.name ?? `Game ${pending.book.gameNumber}`} ·{' '}
            current ticket {pad(pending.entry.lastTicket)} · {locationLabel(pending.book.location)} ·{' '}
            {pending.date}</p>
          {pending.recovery ? (
            <p>This final sale is already in history: {pending.entry.sold} tickets,{' '}
              {formatCents(pending.entry.amountCents)} on {pending.entry.date}. Confirming
              records no new money; it only marks the book completed and frees its location.</p>
          ) : (
            <p>{pending.entry.sold} remaining tickets × {formatCents(pending.entry.priceCents)} ={' '}
              {formatCents(pending.entry.amountCents)}. The book will be marked completed and
              its location freed.</p>
          )}
          <button className="btn btn--green btn--submit" type="button" onClick={confirm}>
            {pending.recovery ? 'Confirm recovery' : 'Confirm book sale'}
          </button>
          <button className="btn btn--danger" type="button" onClick={() => { setPending(null); setNotice('Cancelled — nothing was sold.') }}>
            Cancel
          </button>
        </section>
      )}
    </section>
  )
}
