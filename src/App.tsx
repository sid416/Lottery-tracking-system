import { useEffect, useState } from 'react'
import BookSaleView from './BookSaleView'
import BooksView from './BooksView'
import DayCloseView from './DayCloseView'
import GamesView from './GamesView'
import SalesView from './SalesView'
import DesktopData from './DesktopData'
import { desktopBridge, type DesktopBridge } from './storage'

// Color families a counter worker already knows, flat and modern: green and
// yellow for game information, warm red for sales, blue for closing. Only
// screens that exist get a tile (story 9).
const VIEWS = [
  { id: 'games', label: 'Games', tone: 'green' },
  { id: 'books', label: 'Books', tone: 'yellow' },
  { id: 'sales', label: 'Sales', tone: 'red' },
  { id: 'close', label: 'Day close', tone: 'blue' },
  { id: 'book-sale', label: 'Book sale', tone: 'coral' },
] as const
type ViewId = (typeof VIEWS)[number]['id']

function Topbar() {
  return (
    <header className="topbar">
      <div className="topbar-brand">
        <h1>storeops</h1>
        <p className="topbar-tag">Lottery counter</p>
      </div>
      <p className="topbar-date">
        {new Intl.DateTimeFormat(undefined,
          { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date())}
      </p>
    </header>
  )
}

export default function App({ bridge = desktopBridge(), reload }:
  { bridge?: DesktopBridge | null; reload?: () => void } = {}) {
  const [view, setView] = useState<ViewId>('games')
  // Desktop data file corrupt: no views at all. An empty-looking store is
  // how real data gets re-entered over good data (PLAN story 8).
  const dataError = bridge?.storageError() ?? null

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

  if (bridge && dataError) {
    return (
      <main>
        <Topbar />
        <p role="alert">{dataError}</p>
        <DesktopData bridge={bridge} corrupt reload={reload} />
      </main>
    )
  }

  return (
    <main>
      <Topbar />
      <nav className="tiles" aria-label="Main">
        {VIEWS.map((v, i) => (
          <button key={v.id} type="button" className={`tile tile--${v.tone}`}
            aria-label={`${v.label} [Alt+${i + 1}]`} aria-pressed={view === v.id}
            onClick={() => setView(v.id)}>
            <span className="tile-label">{v.label}</span>{' '}
            <span className="tile-key">[Alt+{i + 1}]</span>
          </button>
        ))}
      </nav>
      {bridge && <DesktopData bridge={bridge} reload={reload} />}
      {view === 'games' ? <GamesView /> : view === 'books' ? <BooksView />
        : view === 'sales' ? <SalesView /> : view === 'close' ? <DayCloseView /> : <BookSaleView />}
    </main>
  )
}
