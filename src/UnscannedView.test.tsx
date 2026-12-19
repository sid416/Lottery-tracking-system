import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from './App'
import { loadBooks, saveBooks } from './books'
import { saveGames } from './games'
import { loadSales, saveDraft, saveSales } from './sales'

beforeEach(() => {
  localStorage.clear()
  saveGames(localStorage, [{ number: '1975', name: 'Sample Crossword', priceCents: 500, ticketsPerBook: 60 }])
  saveBooks(localStorage, [
    { gameNumber: '1975', serial: '111222', status: 'active', receivedDate: '2026-12-18', receivedTicket: 0,
      location: { kind: 'green', slot: 7 }, activatedDate: '2026-12-18', startingTicket: 0, currentTicket: 35 },
    { gameNumber: '1975', serial: '555666', status: 'active', receivedDate: '2026-12-18', receivedTicket: 0,
      location: { kind: 'green', slot: 8 }, activatedDate: '2026-12-18', startingTicket: 0, currentTicket: 55 },
    { gameNumber: '1975', serial: '333444', status: 'inventory', receivedDate: '2026-12-18', receivedTicket: 0 },
    { gameNumber: '1975', serial: '999000', status: 'completed', receivedDate: '2026-12-18', receivedTicket: 0,
      activatedDate: '2026-12-18', startingTicket: 0, currentTicket: 60 },
  ])
})

const openSales = async (user: ReturnType<typeof userEvent.setup>) => {
  render(<App />)
  await user.click(screen.getByRole('button', { name: /sales/i }))
}

describe('Unscanned reminder UI', () => {
  it('lists only uncounted active books; count from the list; explicit submit-anyway label', async () => {
    const user = userEvent.setup()
    await openSales(user)
    expect(screen.getByRole('heading', { name: /unscanned/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /mark completed 111222/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /mark completed 555666/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /mark completed 333444/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /mark completed 999000/i })).toBeNull()
    expect(screen.getByRole('button', { name: /^submit$/i })).toBeInTheDocument()

    await user.type(screen.getByLabelText(/ticket barcode/i), '1975-111222-039{enter}')
    expect(screen.getByText(/register total: \$20\.00/i)).toBeInTheDocument()
    // never silent: the remaining book is listed and named in the button
    expect(screen.queryByRole('button', { name: /mark completed 111222/i })).toBeNull()
    expect(screen.getByRole('button', { name: /submit anyway — 1 unscanned/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^submit$/i })).toBeNull()

    // counting from the reminder validates like any scan
    await user.type(screen.getByLabelText(/ticket # for 555666/i), '54')
    await user.click(screen.getByRole('button', { name: /count 555666/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/lower|yesterday/i)
    await user.clear(screen.getByLabelText(/ticket # for 555666/i))
    await user.type(screen.getByLabelText(/ticket # for 555666/i), '57')
    await user.click(screen.getByRole('button', { name: /count 555666/i }))
    expect(screen.getByText(/register total: \$30\.00/i)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /unscanned/i })).toBeNull()

    await user.click(screen.getByRole('button', { name: /^submit$/i }))
    expect(loadSales(localStorage)).toHaveLength(2)
    expect(loadBooks(localStorage).map((b) => b.currentTicket)).toEqual([39, 57, undefined, 60])
  })

  it('mark completed is a draft session entry: survives view switch, removable, commits on submit', async () => {
    const user = userEvent.setup()
    await openSales(user)
    await user.type(screen.getByLabelText(/ticket barcode/i), '1975-111222-039{enter}')
    await user.click(screen.getByRole('button', { name: /mark completed 555666/i }))
    expect(screen.getByText(/marked completed/i)).toBeInTheDocument()
    expect(screen.getByText(/060 \(completed\)/)).toBeInTheDocument()
    expect(screen.getByText(/register total: \$45\.00 \(9 tickets\)/i)).toBeInTheDocument()
    // not immediate: storage still has it active in its slot, no sale yet
    expect(loadBooks(localStorage)[1]).toMatchObject({ status: 'active', currentTicket: 55,
      location: { kind: 'green', slot: 8 } })
    expect(loadSales(localStorage)).toEqual([])

    await user.click(screen.getByRole('button', { name: /books/i }))
    await user.click(screen.getByRole('button', { name: /sales/i }))
    expect(screen.getByText(/register total: \$45\.00/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /remove 555666/i }))
    expect(screen.getByText(/register total: \$20\.00/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /submit anyway — 1 unscanned/i })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /mark completed 555666/i }))
    await user.click(screen.getByRole('button', { name: /^submit$/i }))
    const books = loadBooks(localStorage)
    expect(books[1]).toMatchObject({ status: 'completed', currentTicket: 60 })
    expect(books[1].location).toBeUndefined()
    expect(loadSales(localStorage)).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'completed', serial: '555666', sold: 5, amountCents: 2500 }),
      expect.objectContaining({ kind: 'scan', serial: '111222', amountCents: 2000 })]))
    expect(screen.getByText(/open books: 1/i)).toBeInTheDocument()

    // the freed slot really is reusable through the Books view
    await user.click(screen.getByRole('button', { name: /books/i }))
    await user.selectOptions(screen.getByLabelText(/book to activate/i), '1975-333444')
    await user.selectOptions(screen.getByLabelText(/location/i), 'green')
    await user.type(screen.getByLabelText(/slot/i), '8')
    await user.click(screen.getByRole('button', { name: /put on sale/i }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(loadBooks(localStorage)[2]).toMatchObject({ status: 'active', location: { kind: 'green', slot: 8 } })
  })

  it('submitting a partial shift takes the explicit submit-anyway choice; book stays active', async () => {
    const user = userEvent.setup()
    await openSales(user)
    await user.type(screen.getByLabelText(/ticket barcode/i), '1975-111222-039{enter}')
    await user.click(screen.getByRole('button', { name: /submit anyway — 1 unscanned/i }))
    expect(loadSales(localStorage)).toHaveLength(1)
    expect(loadBooks(localStorage)[1]).toMatchObject({ status: 'active', currentTicket: 55 })
    expect(screen.getByText(/register total: \$0\.00/i)).toBeInTheDocument()
    // next session it is on the reminder again, not forgotten
    expect(screen.getByRole('button', { name: /mark completed 555666/i })).toBeInTheDocument()
  })

  it('a game edited between marking and submit blocks the wrong final sale', async () => {
    const user = userEvent.setup()
    await openSales(user)
    await user.click(screen.getByRole('button', { name: /mark completed 555666/i }))
    // another tab shrinks the book: the 55 -> 60 final sale is no longer true
    saveGames(localStorage, [{ number: '1975', name: 'Sample Crossword', priceCents: 500, ticketsPerBook: 56 }])
    await user.click(screen.getByRole('button', { name: /submit anyway — 1 unscanned/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/price or book size changed/i)
    expect(loadSales(localStorage)).toEqual([])
    expect(loadBooks(localStorage)[1]).toMatchObject({ status: 'active', currentTicket: 55 })
  })
})

describe('review fixes: orphan entries and fresh submit acknowledgement', () => {
  const rewriteBooks = (fn: (b: ReturnType<typeof loadBooks>[number]) => ReturnType<typeof loadBooks>[number]) =>
    saveBooks(localStorage, loadBooks(localStorage).map(fn))
  const activate333 = () => rewriteBooks((b) => (b.serial === '333444'
    ? { ...b, status: 'active' as const, location: { kind: 'green' as const, slot: 9 },
        activatedDate: '2026-12-19', startingTicket: 0, currentTicket: 0 }
    : b))

  it('H1: a counted book completed in another tab stays visible and removable, no deadlock', async () => {
    const user = userEvent.setup()
    await openSales(user)
    await user.type(screen.getByLabelText(/ticket barcode/i), '1975-111222-039{enter}')
    // another tab completes the counted book: it leaves the active table
    rewriteBooks((b) => (b.serial === '111222'
      ? { ...b, status: 'completed' as const, currentTicket: 60, location: undefined } : b))
    await user.click(screen.getByRole('button', { name: /submit anyway — 1 unscanned/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/changed since it was scanned/i)
    expect(loadSales(localStorage)).toEqual([])
    // the orphan entry is rendered independently of active rows, with Remove
    expect(screen.getByRole('heading', { name: /no longer active \(1\)/i })).toBeInTheDocument()
    expect(screen.getByText(/1975-111222 · scan · 035 to 039 · 4 sold, \$20\.00/)).toBeInTheDocument()
    expect(screen.getByText(/register total: \$20\.00/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /remove 111222 · 1975-111222/i }))
    expect(screen.queryByRole('heading', { name: /no longer active/i })).toBeNull()
    expect(screen.getByText(/register total: \$0\.00/i)).toBeInTheDocument()
    // and the session can finish normally afterwards
    await user.type(screen.getByLabelText(/ticket barcode/i), '1975-555666-057{enter}')
    await user.click(screen.getByRole('button', { name: /^submit$/i }))
    expect(loadSales(localStorage)).toEqual([
      expect.objectContaining({ serial: '555666', sold: 2, amountCents: 1000 })])
  })

  it('H1: a restored draft orphan (book already completed) is removable on load', async () => {
    saveDraft(localStorage, { date: '2026-12-19', sessionId: 's-old', entries: [
      { id: 's-old:1975-999000', kind: 'scan', date: '2026-12-19', gameNumber: '1975',
        serial: '999000', lastTicket: 50, currentTicket: 55, sold: 5,
        priceCents: 500, amountCents: 2500 }] })
    const user = userEvent.setup()
    await openSales(user)
    expect(screen.getByRole('heading', { name: /no longer active \(1\)/i })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /remove 999000/i }))
    expect(screen.getByText(/register total: \$0\.00/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/date/i)).toBeEnabled()
  })

  it('H2: a book activated in another tab cannot slip past a plain Submit', async () => {
    const user = userEvent.setup()
    await openSales(user)
    await user.type(screen.getByLabelText(/ticket barcode/i), '1975-111222-039{enter}')
    await user.type(screen.getByLabelText(/ticket barcode/i), '1975-555666-057{enter}')
    expect(screen.getByRole('button', { name: /^submit$/i })).toBeInTheDocument()
    activate333() // never on screen, never acknowledged
    await user.click(screen.getByRole('button', { name: /^submit$/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/active books changed.*now 1 unscanned.*1975-333444/i)
    expect(loadSales(localStorage)).toEqual([])
    // refreshed list shows it; submitting now is an explicit acknowledgement
    expect(screen.getByRole('button', { name: /mark completed 333444/i })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /submit anyway — 1 unscanned/i }))
    expect(loadSales(localStorage)).toHaveLength(2)
  })

  it('H2: submit-anyway for 1 unscanned does not cover a second new book', async () => {
    const user = userEvent.setup()
    await openSales(user)
    await user.type(screen.getByLabelText(/ticket barcode/i), '1975-111222-039{enter}')
    activate333()
    await user.click(screen.getByRole('button', { name: /submit anyway — 1 unscanned/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/now 2 unscanned/i)
    expect(loadSales(localStorage)).toEqual([])
    await user.click(screen.getByRole('button', { name: /submit anyway — 2 unscanned/i }))
    expect(loadSales(localStorage)).toHaveLength(1)
  })

  it('H2: a same-size swap of the unscanned set also needs re-acknowledgement', async () => {
    const user = userEvent.setup()
    await openSales(user)
    await user.type(screen.getByLabelText(/ticket barcode/i), '1975-111222-039{enter}')
    // 555666 leaves, 333444 arrives: still "1 unscanned", a different book
    rewriteBooks((b) => (b.serial === '555666'
      ? { ...b, status: 'completed' as const, currentTicket: 60, location: undefined } : b))
    activate333()
    await user.click(screen.getByRole('button', { name: /submit anyway — 1 unscanned/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/now 1 unscanned.*1975-333444/i)
    expect(loadSales(localStorage)).toEqual([])
    await user.click(screen.getByRole('button', { name: /submit anyway — 1 unscanned/i }))
    expect(loadSales(localStorage)).toHaveLength(1)
  })

  it('a game changed in another tab is refreshed, so re-marking uses the new size', async () => {
    const user = userEvent.setup()
    await openSales(user)
    await user.click(screen.getByRole('button', { name: /mark completed 555666/i }))
    expect(screen.getByText(/register total: \$25\.00/i)).toBeInTheDocument()
    saveGames(localStorage, [{ number: '1975', name: 'Sample Crossword', priceCents: 500, ticketsPerBook: 56 }])
    await user.click(screen.getByRole('button', { name: /submit anyway — 1 unscanned/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/price or book size changed/i)
    await user.click(screen.getByRole('button', { name: /remove 555666/i }))
    await user.click(screen.getByRole('button', { name: /mark completed 555666/i }))
    // fresh game: 55 -> 56 is $5, not the stale 55 -> 60 $25
    expect(screen.getByText(/register total: \$5\.00 \(1 tickets\)/i)).toBeInTheDocument()
  })

  it('tickets already sold in history abort the submit visibly, nothing double-counted', async () => {
    // an earlier session sold 35 -> 39 but the book row never advanced
    saveSales(localStorage, [{ id: 's-earlier:1975-111222', kind: 'scan', date: '2026-12-19',
      gameNumber: '1975', serial: '111222', lastTicket: 35, currentTicket: 39, sold: 4,
      priceCents: 500, amountCents: 2000 }])
    const user = userEvent.setup()
    await openSales(user)
    await user.type(screen.getByLabelText(/ticket barcode/i), '1975-111222-039{enter}')
    await user.click(screen.getByRole('button', { name: /submit anyway — 1 unscanned/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/overlaps a sale already in history/i)
    expect(loadSales(localStorage)).toHaveLength(1)
    expect(loadBooks(localStorage)[0].currentTicket).toBe(35)
  })
})
