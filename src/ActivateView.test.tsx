import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from './App'
import { saveBooks } from './books'
import { saveGames } from './games'

beforeEach(() => {
  localStorage.clear()
  saveGames(localStorage, [{ number: '1975', name: 'Sample Crossword', priceCents: 500, ticketsPerBook: 60 }])
  saveBooks(localStorage, [
    { gameNumber: '1975', serial: '111222', status: 'inventory', receivedDate: '2026-12-19', receivedTicket: 0 },
    { gameNumber: '1975', serial: '333444', status: 'inventory', receivedDate: '2026-12-19', receivedTicket: 0 },
  ])
})

describe('Activate UI', () => {
  it('puts a book on sale and rejects an occupied slot', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: /books/i }))
    await user.selectOptions(screen.getByLabelText(/book to activate/i), '1975-111222')
    await user.selectOptions(screen.getByLabelText(/location/i), 'green')
    await user.type(screen.getByLabelText(/slot/i), '7')
    await user.click(screen.getByRole('button', { name: /put on sale/i }))
    expect(screen.getByText(/green.*7/i)).toBeInTheDocument()
    expect(screen.getByText('active')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText(/book to activate/i), '1975-333444')
    await user.click(screen.getByRole('button', { name: /put on sale/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/occupied/i)
  })
})
