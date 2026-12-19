import { useRef, useState } from 'react'
import { addBook, bookKey, findGame, loadBooks, localToday, saveBooks, type Book } from './books'
import { loadGames } from './games'

export default function BooksView() {
  const [books, setBooks] = useState<Book[]>(() => loadBooks(localStorage))
  const [barcode, setBarcode] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  const [games] = useState(() => loadGames(localStorage))
  const inputRef = useRef<HTMLInputElement>(null)

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const current = loadBooks(localStorage)
    const result = addBook(current, loadGames(localStorage), barcode, localToday())
    if ('errors' in result) {
      setBooks(current)
      setErrors(result.errors)
      inputRef.current?.select() // next scan overwrites, never appends
      return
    }
    const next = [...current, result.book]
    if (!saveBooks(localStorage, next)) {
      setErrors(['Could not save — storage unavailable or full.'])
      return
    }
    setBooks(next)
    setBarcode('')
    setErrors([])
    inputRef.current?.focus()
  }

  return (
    <section>
      <h2>Add books</h2>
      <form onSubmit={submit} noValidate>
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
        {errors.length > 0 && (
          <div role="alert">
            {errors.map((err) => (
              <p key={err}>{err}</p>
            ))}
          </div>
        )}
        <button type="submit">Add to stock</button>
      </form>
      <table>
        <thead>
          <tr><th>Game</th><th>Name</th><th>Serial</th><th>Received</th><th>Status</th></tr>
        </thead>
        <tbody>
          {books.map((b) => (
            <tr key={bookKey(b)}>
              <td>{b.gameNumber}</td>
              <td>{findGame(games, b.gameNumber)?.name ?? '?'}</td>
              <td>{b.serial}</td>
              <td>{b.receivedDate}</td>
              <td>{b.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
