import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from './App'
import { loadBooks, saveBooks } from './books'
import { saveGames } from './games'
import { loadSales } from './sales'

beforeEach(() => {
  localStorage.clear()
  saveGames(localStorage, [{ number: '1975', name: 'Sample Crossword', priceCents: 500, ticketsPerBook: 60 }])
  saveBooks(localStorage, [
    { gameNumber: '1975', serial: '111222', status: 'active', receivedDate: '2026-12-18', receivedTicket: 0,
      location: { kind: 'green', slot: 7 }, activatedDate: '2026-12-18', startingTicket: 0, currentTicket: 35 },
    { gameNumber: '1975', serial: '555666', status: 'active', receivedDate: '2026-12-18', receivedTicket: 0,
      location: { kind: 'green', slot: 8 }, activatedDate: '2026-12-18', startingTicket: 0, currentTicket: 10 },
  ])
})

describe('Sales entry UI', () => {
  it('scan updates running total, re-scan updates, submit commits', async () => {
    const user = userEvent.setup()
    render(<App />)
    fireEvent.keyDown(window, { key: '3', altKey: true })
    expect(screen.getByText(/open books: 2/i)).toBeInTheDocument()
    await user.type(screen.getByLabelText(/ticket barcode/i), '1975-111222-039{enter}')
    expect(screen.getByText(/register total: \$20\.00/i)).toBeInTheDocument()
    await user.type(screen.getByLabelText(/ticket barcode/i), '1975-111222-041{enter}')
    expect(screen.getByText(/register total: \$30\.00/i)).toBeInTheDocument()
    expect(screen.getByText(/updated/i)).toBeInTheDocument()
    await user.type(screen.getByLabelText(/ticket barcode/i), '1975-111222-030{enter}')
    expect(screen.getByRole('alert')).toHaveTextContent(/lower|yesterday/i)
    await user.click(screen.getByRole('button', { name: /submit/i }))
    expect(loadBooks(localStorage)[0].currentTicket).toBe(41)
    expect(loadSales(localStorage)).toHaveLength(1)
    expect(screen.getByText(/register total: \$0\.00/i)).toBeInTheDocument()
  })
  it('manual fallback works; empty submit is an error', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: /sales/i }))
    await user.click(screen.getByRole('button', { name: /submit/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/nothing/i)
    await user.selectOptions(screen.getByLabelText(/find book/i), '1975-555666')
    await user.type(screen.getByLabelText(/current ticket/i), '12')
    await user.click(screen.getByRole('button', { name: /record/i }))
    expect(screen.getByText(/register total: \$10\.00/i)).toBeInTheDocument()
  })
})

describe('draft survives view switch', () => {
  it('unsubmitted scans are still there after leaving and returning', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: /sales/i }))
    await user.type(screen.getByLabelText(/ticket barcode/i), '1975-111222-039{enter}')
    await user.click(screen.getByRole('button', { name: /books/i }))
    await user.click(screen.getByRole('button', { name: /sales/i }))
    expect(screen.getByText(/register total: \$20\.00/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /remove 111222/i }))
    expect(screen.getByText(/register total: \$0\.00/i)).toBeInTheDocument()
  })
})
