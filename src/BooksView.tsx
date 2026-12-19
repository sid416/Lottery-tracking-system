import { useRef, useState } from 'react'
import {
  activateBook, addBook, bookKey, findGame, loadBooks, localToday, locationLabel,
  saveBooks, type Book, type LocationKind,
} from './books'
import { isClosed, loadCloses } from './close'
import { loadGames } from './games'
import { appStorage } from './storage'

export default function BooksView() {
  const [books, setBooks] = useState<Book[]>(() => loadBooks(appStorage))
  const [barcode, setBarcode] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  const [games] = useState(() => loadGames(appStorage))
  const inputRef = useRef<HTMLInputElement>(null)
  const [activateKey, setActivateKey] = useState('')
  const [kind, setKind] = useState<LocationKind>('counter')
  const [slot, setSlot] = useState('')

  function persist(next: Book[]): boolean {
    if (!saveBooks(appStorage, next)) {
      setErrors(['Could not save — storage unavailable or full.'])
      return false
    }
    setBooks(next)
    setErrors([])
    return true
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const current = loadBooks(appStorage)
    const result = addBook(current, loadGames(appStorage), barcode, localToday())
    if ('errors' in result) {
      setBooks(current)
      setErrors(result.errors)
      inputRef.current?.select() // next scan overwrites, never appends
      return
    }
    if (persist([...current, result.book])) {
      setBarcode('')
      inputRef.current?.focus()
    }
  }

  function activate(e: React.FormEvent) {
    e.preventDefault()
    const current = loadBooks(appStorage)
    // A book put on sale today could never be counted into a locked today.
    if (isClosed(loadCloses(appStorage), localToday())) {
      setBooks(current)
      setErrors([`${localToday()} is closed and locked, so no book can be put on sale today. ` +
        'Activate it tomorrow.'])
      return
    }
    const result = activateBook(current, activateKey, kind, slot, localToday())
    if ('errors' in result) {
      setBooks(current)
      setErrors(result.errors)
      return
    }
    if (persist(result.books)) setActivateKey('')
  }

  const inventory = books.filter((b) => b.status === 'inventory')

  return (
    <section className="screen screen--yellow">
      <h2>Add / activate books</h2>
      <form className="panel scan-form" onSubmit={submit} noValidate>
        <label>
          Book barcode
          <input
            value={barcode}
            autoFocus
            ref={inputRef}
            maxLength={24}
            onChange={(e) => setBarcode(e.target.value)}
            placeholder="1975-111222-000"
          />
        </label>
        <button className="btn btn--teal btn--big" type="submit">Add to stock</button>
      </form>
      <form className="panel form-grid" onSubmit={activate} noValidate>
        <label>
          Book to activate
          <select value={activateKey} onChange={(e) => setActivateKey(e.target.value)}>
            <option value="">Choose a book…</option>
            {inventory.map((b) => (
              <option key={bookKey(b)} value={bookKey(b)}>
                {b.gameNumber} · {findGame(games, b.gameNumber)?.name ?? '?'} · serial {b.serial.slice(0, 3)} {b.serial.slice(3)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Location
          <select value={kind} onChange={(e) => setKind(e.target.value as LocationKind)}>
            <option value="counter">Counter bin</option>
            <option value="black">Black machine</option>
            <option value="green">Green machine</option>
          </select>
        </label>
        <label>
          Slot
          <input value={slot} maxLength={3} onChange={(e) => setSlot(e.target.value)} />
        </label>
        <button className="btn btn--green" type="submit">Put on sale</button>
      </form>
      {errors.length > 0 && (
        <div role="alert">
          {errors.map((err) => (
            <p key={err}>{err}</p>
          ))}
        </div>
      )}
      <p className="stat">Active books: {books.filter((b) => b.status === 'active').length}</p>
      <div className="table-wrap"><table>
        <thead>
          <tr><th>Game</th><th>Name</th><th>Serial</th><th>Received</th><th>Status</th><th>Location</th><th>Ticket</th></tr>
        </thead>
        <tbody>
          {books.map((b) => (
            <tr key={bookKey(b)}>
              <td>{b.gameNumber}</td>
              <td>{findGame(games, b.gameNumber)?.name ?? '?'}</td>
              <td>{b.serial}</td>
              <td>{b.receivedDate}</td>
              <td>{b.status}</td>
              <td>{locationLabel(b.location)}</td>
              <td>{b.currentTicket ?? b.receivedTicket}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </section>
  )
}
