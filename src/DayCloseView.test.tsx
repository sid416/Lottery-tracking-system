import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from './App'
import { loadBooks, saveBooks } from './books'
import { loadCloses, saveCloses, type DayClose } from './close'
import { saveGames } from './games'
import { loadSales, saveDraft, saveSales, type SaleEntry } from './sales'

const D = '2026-12-18'
const scan111: SaleEntry = { id: 's1:1975-111222', kind: 'scan', date: D, gameNumber: '1975',
  serial: '111222', lastTicket: 35, currentTicket: 39, sold: 4, priceCents: 500, amountCents: 2000 }
const zero555: SaleEntry = { id: 's2:1975-555666', kind: 'scan', date: D, gameNumber: '1975',
  serial: '555666', lastTicket: 55, currentTicket: 55, sold: 0, priceCents: 500, amountCents: 0 }
const closed: DayClose = { date: D, instantSalesCents: 2000, instantTickets: 4,
  onlineSalesCents: 10000, onlineCancelsCents: 500, onlinePayoutsCents: 3000,
  instantPayoutsCents: 1000, netCents: 7500 }

beforeEach(() => {
  localStorage.clear()
  saveGames(localStorage, [{ number: '1975', name: 'Sample Crossword', priceCents: 500, ticketsPerBook: 60 }])
  saveBooks(localStorage, [
    { gameNumber: '1975', serial: '111222', status: 'active', receivedDate: '2026-12-01', receivedTicket: 0,
      location: { kind: 'green', slot: 7 }, activatedDate: '2026-12-10', startingTicket: 0, currentTicket: 39 },
    { gameNumber: '1975', serial: '555666', status: 'active', receivedDate: '2026-12-01', receivedTicket: 0,
      location: { kind: 'green', slot: 8 }, activatedDate: '2026-12-10', startingTicket: 0, currentTicket: 55 },
    { gameNumber: '1975', serial: '333444', status: 'inventory', receivedDate: '2026-12-01', receivedTicket: 0 },
  ])
  saveSales(localStorage, [scan111])
})

type User = ReturnType<typeof userEvent.setup>
const setDate = (date: string) =>
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: date } })
async function fill(user: User, fields: Record<string, string>) {
  for (const [label, value] of Object.entries(fields)) {
    await user.clear(screen.getByLabelText(new RegExp(label, 'i')))
    await user.type(screen.getByLabelText(new RegExp(label, 'i')), value)
  }
}
async function openClose(user: User) {
  render(<App />)
  await user.click(screen.getByRole('button', { name: /day close/i }))
  setDate(D)
}

describe('Day close UI', () => {
  it('Alt+4; unresolved listed and block; fresh storage decides; then locked', async () => {
    const user = userEvent.setup()
    render(<App />)
    fireEvent.keyDown(window, { key: '4', altKey: true })
    expect(screen.getByRole('heading', { name: /day close/i })).toBeInTheDocument()
    setDate(D)
    // derived, not typed: only the $20 record dated D; 555666 unresolved
    expect(screen.getByText(/instant sales: \$20\.00 \(4 tickets/i)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /unresolved books \(1\)/i })).toBeInTheDocument()
    expect(screen.getByText(/1975-555666/)).toBeInTheDocument()
    expect(screen.queryByText(/other payouts|drop amount/i)).toBeNull()

    await fill(user, { 'online sales': '100', 'online cancels': '5',
      'online payouts': '30', 'instant payouts': '10' })
    expect(screen.getByText(/daily net preview: \$75\.00/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^close day$/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/unresolved.*1975-555666/i)
    expect(loadCloses(localStorage)).toEqual([])

    // another tab counts 555666 (zero-sale): the click approved the old
    // figures, so it closes nothing and refreshes; the reviewed retry works
    saveSales(localStorage, [scan111, zero555])
    await user.click(screen.getByRole('button', { name: /^close day$/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/figures changed.*nothing was closed.*refreshed/i)
    expect(loadCloses(localStorage)).toEqual([])
    expect(screen.queryByRole('heading', { name: /unresolved/i })).toBeNull()
    await user.click(screen.getByRole('button', { name: /^close day$/i }))
    expect(loadCloses(localStorage)).toEqual([closed])
    expect(screen.getByText(/already closed and locked/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/online sales/i)).toBeDisabled()
    expect(screen.queryByRole('button', { name: /^close day$/i })).toBeNull()
    expect(screen.getByRole('heading', { name: /closed days/i })).toBeInTheDocument()
    expect(screen.getByText(new RegExp(`${D} · net \\$75\\.00`, 'i'))).toBeInTheDocument()
  })

  it('cancels over sales plus negative net warn and need the distinct confirm', async () => {
    const user = userEvent.setup()
    saveSales(localStorage, [scan111, zero555])
    await openClose(user)
    await fill(user, { 'online sales': '10', 'online cancels': '20', 'instant payouts': '100' })
    expect(screen.getByText(/daily net preview: -\$90\.00/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^close day$/i }))
    expect(screen.getByText(/online cancels \(\$20\.00\) exceed/i)).toBeInTheDocument()
    expect(screen.getByText(/net is negative/i)).toBeInTheDocument()
    expect(loadCloses(localStorage)).toEqual([]) // warned, not closed

    // changing an input withdraws the pending confirmation
    await fill(user, { 'instant payouts': '90' })
    expect(screen.queryByRole('button', { name: /confirm close/i })).toBeNull()
    await user.click(screen.getByRole('button', { name: /^close day$/i }))
    await user.click(screen.getByRole('button', { name: /confirm close with warnings/i }))
    expect(loadCloses(localStorage)).toMatchObject([{ date: D, netCents: -8000 }])
  })

  it('draft for that day, malformed amount, and future date all block visibly', async () => {
    const user = userEvent.setup()
    saveSales(localStorage, [scan111, zero555])
    saveDraft(localStorage, { date: D, sessionId: 's9',
      entries: [{ ...scan111, id: 's9:1975-111222', lastTicket: 39, currentTicket: 41, sold: 2, amountCents: 1000 }] })
    await openClose(user)
    await user.click(screen.getByRole('button', { name: /^close day$/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/unsubmitted|draft/i)
    expect(loadCloses(localStorage)).toEqual([])

    saveDraft(localStorage, null)
    await fill(user, { 'online sales': '1.234' })
    expect(screen.getByText(/daily net preview: —/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^close day$/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/online sales/i)

    setDate('2999-01-01')
    await user.click(screen.getByRole('button', { name: /^close day$/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/future/i)
    expect(loadCloses(localStorage)).toEqual([])
  })

  it('a closed day shows its record locked, and sales entry into it is blocked', async () => {
    const user = userEvent.setup()
    saveSales(localStorage, [scan111, zero555])
    saveCloses(localStorage, [closed])
    await openClose(user)
    expect(screen.getByText(/already closed and locked/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/instant payouts/i)).toBeDisabled()
    expect(screen.queryByRole('button', { name: /^close day$/i })).toBeNull()

    await user.click(screen.getByRole('button', { name: /sales/i }))
    setDate(D)
    await user.type(screen.getByLabelText(/ticket barcode/i), '1975-111222-040{enter}')
    expect(screen.getByRole('alert')).toHaveTextContent(/closed and locked/i)
    expect(screen.getByText(/register total: \$0\.00/i)).toBeInTheDocument()
    expect(loadSales(localStorage)).toHaveLength(2)
  })

  it('a restored draft cannot submit into a day closed in another tab', async () => {
    const user = userEvent.setup()
    saveSales(localStorage, [])
    saveBooks(localStorage, loadBooks(localStorage).map((b) =>
      b.serial === '111222' ? { ...b, currentTicket: 35 } : b))
    saveDraft(localStorage, { date: D, sessionId: 's1', entries: [scan111] })
    saveCloses(localStorage, [closed])
    render(<App />)
    await user.click(screen.getByRole('button', { name: /sales/i }))
    expect(screen.getByText(/register total: \$20\.00/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /submit anyway/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/closed and locked/i)
    expect(loadSales(localStorage)).toEqual([])
    expect(loadBooks(localStorage)[0].currentTicket).toBe(35)
  })
})
