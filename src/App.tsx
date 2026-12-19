import { useEffect, useState } from 'react'
import BookSaleView from './BookSaleView'
import BooksView from './BooksView'
import DayCloseView from './DayCloseView'
import GamesView from './GamesView'
import SalesView from './SalesView'

const VIEWS = [
  { id: 'games', label: 'Games' },
  { id: 'books', label: 'Books' },
  { id: 'sales', label: 'Sales' },
  { id: 'close', label: 'Day close' },
  { id: 'book-sale', label: 'Book sale' },
] as const
type ViewId = (typeof VIEWS)[number]['id']

export default function App() {
  const [view, setView] = useState<ViewId>('games')

  // Keyboard-first like the store system; Alt+number because F-keys are the browser's.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!e.altKey || e.ctrlKey || e.metaKey) return
      const target = VIEWS[Number(e.key) - 1]
      if (target) {
        e.preventDefault()
        setView(target.id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <main>
      <h1>storeops</h1>
      <nav>
        {VIEWS.map((v, i) => (
          <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => setView(v.id)}>
            {v.label} [Alt+{i + 1}]
          </button>
        ))}
      </nav>
      {view === 'games' ? <GamesView /> : view === 'books' ? <BooksView />
        : view === 'sales' ? <SalesView /> : view === 'close' ? <DayCloseView /> : <BookSaleView />}
    </main>
  )
}
