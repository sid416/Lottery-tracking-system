import { useState } from 'react'
import {
  formatCents,
  loadGames,
  saveGames,
  sortedGames,
  validateGame,
  type Game,
  type GameInput,
} from './games'
import { gameEditConflict, loadBooks } from './books'
import { appStorage } from './storage'

const EMPTY: GameInput = { number: '', name: '', price: '', ticketsPerBook: '' }

export default function GamesView() {
  const [games, setGames] = useState<Game[]>(() => loadGames(appStorage))
  const [form, setForm] = useState<GameInput>(EMPTY)
  const [editing, setEditing] = useState<string | undefined>()
  const [errors, setErrors] = useState<string[]>([])

  function submit(e: React.FormEvent) {
    e.preventDefault()
    // Re-read storage so a second tab's games are not silently overwritten.
    const current = loadGames(appStorage)
    if (editing && !current.some((g) => g.number === editing)) {
      setGames(current)
      setErrors(['That game no longer exists. List refreshed.'])
      return
    }
    const result = validateGame(form, current, editing)
    if ('errors' in result) {
      setErrors(result.errors)
      return
    }
    if (editing) {
      const conflict = gameEditConflict(loadBooks(appStorage), editing, result.game)
      if (conflict) {
        setErrors([conflict])
        return
      }
    }
    const next = editing
      ? current.map((g) => (g.number === editing ? result.game : g))
      : [...current, result.game]
    if (!saveGames(appStorage, next)) {
      setErrors(['Could not save — storage unavailable or full.'])
      return
    }
    setGames(next)
    setForm(EMPTY)
    setEditing(undefined)
    setErrors([])
  }

  function startEdit(g: Game) {
    setEditing(g.number)
    setErrors([])
    setForm({
      number: g.number,
      name: g.name,
      price: formatCents(g.priceCents).slice(1),
      ticketsPerBook: String(g.ticketsPerBook),
    })
  }

  const field = (label: string, key: keyof GameInput) => (
    <label>
      {label}
      <input
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      />
    </label>
  )

  return (
    <section className="screen screen--green">
      <h2>Game info</h2>
      <form className="panel form-grid" onSubmit={submit} noValidate>
        {field('Game number', 'number')}
        {field('Name', 'name')}
        {field('Price ($)', 'price')}
        {field('Tickets per book', 'ticketsPerBook')}
        {errors.length > 0 && (
          <div role="alert">
            {errors.map((err) => (
              <p key={err}>{err}</p>
            ))}
          </div>
        )}
        <button className="btn btn--green" type="submit">{editing ? 'Save game' : 'Add game'}</button>
        {editing && (
          <button
            type="button"
            onClick={() => {
              setEditing(undefined)
              setForm(EMPTY)
              setErrors([])
            }}
          >
            Cancel
          </button>
        )}
      </form>
      <div className="table-wrap"><table>
        <thead>
          <tr>
            <th>Number</th>
            <th>Name</th>
            <th>Price</th>
            <th>Tickets/book</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {sortedGames(games).map((g) => (
            <tr key={g.number}>
              <td>{g.number}</td>
              <td>{g.name}</td>
              <td>{formatCents(g.priceCents)}</td>
              <td>{g.ticketsPerBook}</td>
              <td>
                <button className="btn btn--quiet" type="button" onClick={() => startEdit(g)}>
                  Edit {g.number}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </section>
  )
}
