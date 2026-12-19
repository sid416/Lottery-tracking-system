import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from './App'
import { loadBooks, localToday, saveBooks } from './books'
import { saveCloses } from './close'
import { saveGames } from './games'
import { loadSales, saveDraft, saveSales, type SaleEntry } from './sales'

const D = '2026-12-18'
const scan111: SaleEntry = { id: 's1:1975-111222', kind: 'scan', date: '2026-12-17',
  gameNumber: '1975', serial: '111222', lastTicket: 35, currentTicket: 39, sold: 4,
  priceCents: 500, amountCents: 2000 }

beforeEach(() => {
  localStorage.clear()
  saveGames(localStorage, [{ number: '1975', name: 'Sample Crossword', priceCents: 500, ticketsPerBook: 60 }])
  saveBooks(localStorage, [
    { gameNumber: '1975', serial: '111222', status: 'active', receivedDate: '2026-12-01', receivedTicket: 0,
      location: { kind: 'green', slot: 7 }, activatedDate: '2026-12-10', startingTicket: 0, currentTicket: 39 },
    { gameNumber: '1975', serial: '555666', status: 'active', receivedDate: '2026-12-01', receivedTicket: 55,
      location: { kind: 'green', slot: 8 }, activatedDate: '2026-12-10', startingTicket: 55, currentTicket: 55 },
    { gameNumber: '1975', serial: '333444', status: 'inventory', receivedDate: '2026-12-01', receivedTicket: 0 },
  ])
  saveSales(localStorage, [scan111])
})

type User = ReturnType<typeof userEvent.setup>
const setDate = (date: string) => fireEvent.change(screen.getByLabelText('Date'), { target: { value: date } })
async function open(user: User) {
  render(<App />)
  await user.click(screen.getByRole('button', { name: /book sale/i }))
  setDate(D)
}
async function scan(user: User, code: string) {
  const input = screen.getByLabelText(/ticket barcode/i)
  await user.clear(input)
  await user.type(input, code)
  await user.click(screen.getByRole('button', { name: /^scan book$/i }))
}

describe('Book sale UI', () => {
  it('Alt+5, today default, mismatch rejected, confirm shows figures, cancel does nothing', async () => {
    const user = userEvent.setup()
    render(<App />)
    fireEvent.keyDown(window, { key: '5', altKey: true })
    expect(screen.getByRole('heading', { name: /book sale/i })).toBeInTheDocument()
    expect(screen.getByLabelText('Date')).toHaveValue(localToday())
    expect(screen.queryByText(/other payouts|drop amount/i)).toBeNull()
    setDate(D)

    await scan(user, '1975-111222-045') // uncounted sales: never absorbed
    expect(screen.getByRole('alert')).toHaveTextContent(/sales entry first/i)
    expect(screen.queryByRole('button', { name: /confirm book sale/i })).toBeNull()

    await scan(user, '1975-111222-039')
    expect(screen.getByText(/21 remaining tickets.*\$105\.00/i)).toBeInTheDocument()
    expect(screen.getByText(/current ticket 039.*green machine slot 7/i)).toBeInTheDocument()
    // quoting writes nothing; cancel does nothing either
    expect(loadSales(localStorage)).toEqual([scan111])
    await user.click(screen.getByRole('button', { name: /^cancel$/i }))
    expect(screen.queryByRole('button', { name: /confirm book sale/i })).toBeNull()
    expect(loadSales(localStorage)).toEqual([scan111])
    expect(loadBooks(localStorage).find((b) => b.serial === '111222')?.status).toBe('active')

    await scan(user, '1975-111222-039')
    await user.click(screen.getByRole('button', { name: /confirm book sale/i }))
    expect(screen.getByText(/book sale recorded: 1975-111222.*21 tickets, \$105\.00/i)).toBeInTheDocument()
    expect(loadSales(localStorage)).toEqual([scan111, expect.objectContaining(
      { kind: 'book-sale', sold: 21, amountCents: 10500, date: D })])
    const sold = loadBooks(localStorage).find((b) => b.serial === '111222')
    expect(sold).toMatchObject({ status: 'completed', currentTicket: 60 })
    expect(sold?.location).toBeUndefined()
    // already completed: a second sale is rejected visibly
    await scan(user, '1975-111222-039')
    expect(screen.getByRole('alert')).toHaveTextContent(/completed/i)
    expect(loadSales(localStorage)).toHaveLength(2)
  })

  it('Find Ticket searches active books and requires the typed physical ticket, exact', async () => {
    const user = userEvent.setup()
    await open(user)
    expect(screen.queryByRole('button', { name: /333444/ })).toBeNull() // inventory
    await user.type(screen.getByLabelText(/find ticket/i), 'crossword')
    expect(screen.getByRole('button', { name: /sell book 1975-555666/i })).toBeInTheDocument()
    await user.clear(screen.getByLabelText(/find ticket/i))
    await user.type(screen.getByLabelText(/find ticket/i), '555')
    expect(screen.queryByRole('button', { name: /sell book 1975-111222/i })).toBeNull()
    // the list alone sells nothing: no ticket, then the wrong ticket
    await user.click(screen.getByRole('button', { name: /sell book 1975-555666/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/physical book/i)
    expect(screen.queryByRole('button', { name: /confirm book sale/i })).toBeNull()
    await user.type(screen.getByLabelText(/physical current ticket/i), '056')
    await user.click(screen.getByRole('button', { name: /sell book 1975-555666/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/056.*055.*sales entry first/i)
    expect(loadSales(localStorage)).toEqual([scan111])
    await user.clear(screen.getByLabelText(/physical current ticket/i))
    await user.type(screen.getByLabelText(/physical current ticket/i), '055')
    await user.click(screen.getByRole('button', { name: /sell book 1975-555666/i }))
    expect(screen.getByText(/5 remaining tickets.*\$25\.00/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /confirm book sale/i }))
    expect(loadBooks(localStorage).find((b) => b.serial === '555666')?.status).toBe('completed')
    expect(loadSales(localStorage).at(-1)).toMatchObject({ kind: 'book-sale', sold: 5, amountCents: 2500 })
  })

  it('price changed in another tab after the quote: confirm aborts, reviewed re-scan works', async () => {
    const user = userEvent.setup()
    await open(user)
    await scan(user, '1975-111222-039')
    expect(screen.getByText(/\$105\.00/)).toBeInTheDocument()
    saveGames(localStorage, [{ number: '1975', name: 'Sample Crossword', priceCents: 600, ticketsPerBook: 60 }])
    await user.click(screen.getByRole('button', { name: /confirm book sale/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/changed since.*nothing was sold/i)
    expect(loadSales(localStorage)).toEqual([scan111])
    expect(screen.queryByRole('button', { name: /confirm book sale/i })).toBeNull()
    await scan(user, '1975-111222-039')
    expect(screen.getByText(/21 remaining tickets.*\$126\.00/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /confirm book sale/i }))
    expect(loadSales(localStorage).at(-1)).toMatchObject({ priceCents: 600, amountCents: 12600 })
  })

  it('closed day and a draft for the book block visibly; changing date withdraws a quote', async () => {
    const user = userEvent.setup()
    saveDraft(localStorage, { date: D, sessionId: 'x', entries: [{ ...scan111, id: 'x:1', date: D,
      lastTicket: 39, currentTicket: 45, sold: 6, amountCents: 3000 }] })
    await open(user)
    await scan(user, '1975-111222-039')
    expect(screen.getByRole('alert')).toHaveTextContent(/unsubmitted.*submit or remove/i)
    saveDraft(localStorage, null)
    saveCloses(localStorage, [{ date: D, instantSalesCents: 0, instantTickets: 0, onlineSalesCents: 0,
      onlineCancelsCents: 0, onlinePayoutsCents: 0, instantPayoutsCents: 0, netCents: 0 }])
    await scan(user, '1975-111222-039')
    expect(screen.getByRole('alert')).toHaveTextContent(/closed and locked/i)
    expect(loadSales(localStorage)).toEqual([scan111])
  })

  it('damaged storage blocks the sale and is never overwritten', async () => {
    const user = userEvent.setup()
    localStorage.setItem('storeops.sales.v1', '{broken')
    await open(user)
    await scan(user, '1975-111222-039')
    expect(screen.getByRole('alert')).toHaveTextContent(/damaged/i)
    expect(localStorage.getItem('storeops.sales.v1')).toBe('{broken')
    expect(loadBooks(localStorage).find((b) => b.serial === '111222')?.status).toBe('active')
  })

  it('recovery in the UI: recorded sale finished with no new money, day closed, price changed', async () => {
    const user = userEvent.setup()
    const recorded: SaleEntry = { id: 'book-sale:1975-111222', kind: 'book-sale', date: D,
      gameNumber: '1975', serial: '111222', lastTicket: 39, currentTicket: 60, sold: 21,
      priceCents: 500, amountCents: 10500 }
    saveSales(localStorage, [scan111, recorded]) // sale saved, book update failed
    saveCloses(localStorage, [{ date: D, instantSalesCents: 10500, instantTickets: 21,
      onlineSalesCents: 0, onlineCancelsCents: 0, onlinePayoutsCents: 0,
      instantPayoutsCents: 0, netCents: 10500 }])
    saveGames(localStorage, [{ number: '1975', name: 'Sample Crossword', priceCents: 600, ticketsPerBook: 50 }])
    await open(user)
    expect(screen.queryByRole('button', { name: /sell book 1975-111222/i })).toBeNull()
    await user.click(screen.getByRole('button', { name: /finish recorded sale 1975-111222/i }))
    expect(screen.getByText(/already in history: 21 tickets, \$105\.00.*no new money/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /confirm recovery/i }))
    expect(screen.getByText(/recorded sale finished: 1975-111222.*no new money recorded/i)).toBeInTheDocument()
    expect(loadSales(localStorage)).toEqual([scan111, recorded])
    const book = loadBooks(localStorage).find((b) => b.serial === '111222')
    expect(book).toMatchObject({ status: 'completed', currentTicket: 60 })
    expect(book?.location).toBeUndefined()
  })

  it('day close shows and blocks on an active book with a recorded final sale', async () => {
    const user = userEvent.setup()
    saveBooks(localStorage, loadBooks(localStorage).filter((b) => b.serial === '111222'))
    saveSales(localStorage, [scan111, { id: 'book-sale:1975-111222', kind: 'book-sale', date: D,
      gameNumber: '1975', serial: '111222', lastTicket: 39, currentTicket: 60, sold: 21,
      priceCents: 500, amountCents: 10500 }])
    render(<App />)
    await user.click(screen.getByRole('button', { name: /day close/i }))
    setDate(D)
    expect(screen.getByRole('heading', { name: /recorded final sales to finish/i })).toBeInTheDocument()
    expect(screen.getByText(/still active but already has a final sale/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^close day$/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/still active.*cannot close.*finish recorded sale/i)
    expect(screen.queryByText(/already closed and locked/i)).toBeNull()
  })
})
