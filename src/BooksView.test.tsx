import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from './App'
import { saveGames } from './games'

beforeEach(() => {
  localStorage.clear()
  saveGames(localStorage, [{ number: '1975', name: 'Sample Crossword', priceCents: 500, ticketsPerBook: 60 }])
})

describe('Add books UI', () => {
  it('scans a book into inventory, rejects duplicate, persists', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<App />)
    await user.click(screen.getByRole('button', { name: /books/i }))
    const box = screen.getByLabelText(/barcode/i)
    await user.type(box, '01975-111222-000{enter}')
    expect(screen.getByText('111222')).toBeInTheDocument()
    expect(screen.getByText(/inventory/i)).toBeInTheDocument()
    await user.type(screen.getByLabelText(/barcode/i), '1975-111222-000{enter}')
    expect(screen.getByRole('alert')).toHaveTextContent(/already/i)
    expect(screen.getAllByText('111222')).toHaveLength(1)
    unmount()
    render(<App />)
    await user.click(screen.getByRole('button', { name: /books/i }))
    expect(screen.getByText('111222')).toBeInTheDocument()
  })
  it('unknown game shows an error and saves nothing', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: /books/i }))
    await user.type(screen.getByLabelText(/barcode/i), '1234-111222-000{enter}')
    expect(screen.getByRole('alert')).toHaveTextContent(/unknown game/i)
    expect(screen.queryByText('111222')).not.toBeInTheDocument()
  })
})
