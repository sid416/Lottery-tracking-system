import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from './App'
import { saveGames } from './games'

beforeEach(() => {
  localStorage.clear()
  saveGames(localStorage, [
    { number: '90002', name: 'Sample Millions', priceCents: 1000, ticketsPerBook: 30 },
    { number: '90001', name: 'Sample Crossword', priceCents: 500, ticketsPerBook: 60 },
  ])
})

async function fill(user: ReturnType<typeof userEvent.setup>, fields: Record<string, string>) {
  for (const [label, value] of Object.entries(fields)) {
    await user.clear(screen.getByLabelText(label))
    await user.type(screen.getByLabelText(label), value)
  }
}

describe('Game info UI', () => {
  it('lists games sorted by number with dollar prices', () => {
    render(<App />)
    const rows = screen.getAllByRole('row').slice(1)
    expect(rows.map((r) => within(r).getAllByRole('cell')[0].textContent)).toEqual(['90001', '90002'])
    expect(screen.getByText('$5.00')).toBeInTheDocument()
  })

  it('adds a game and persists it across remount', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<App />)
    await fill(user, { 'Game number': '90003', Name: 'Sample Gold', 'Price ($)': '20', 'Tickets per book': '20' })
    await user.click(screen.getByRole('button', { name: /add game/i }))
    expect(screen.getByText('Sample Gold')).toBeInTheDocument()
    unmount()
    render(<App />)
    expect(screen.getByText('Sample Gold')).toBeInTheDocument()
  })

  it('rejects a duplicate number with a visible error and adds nothing', async () => {
    const user = userEvent.setup()
    render(<App />)
    await fill(user, { 'Game number': '90001', Name: 'Dupe', 'Price ($)': '5', 'Tickets per book': '60' })
    await user.click(screen.getByRole('button', { name: /add game/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/already exists/i)
    expect(screen.queryByText('Dupe')).not.toBeInTheDocument()
  })

  it('rejects invalid input with a visible error', async () => {
    const user = userEvent.setup()
    render(<App />)
    await fill(user, { 'Game number': '90009', Name: 'Bad', 'Price ($)': '0', 'Tickets per book': '2.5' })
    await user.click(screen.getByRole('button', { name: /add game/i }))
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.queryByText('Bad')).not.toBeInTheDocument()
  })

  it('edits an existing game', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: /edit 90001/i }))
    await fill(user, { Name: 'Sample Crossword Plus', 'Tickets per book': '50' })
    await user.click(screen.getByRole('button', { name: /save/i }))
    expect(screen.getByText('Sample Crossword Plus')).toBeInTheDocument()
    expect(screen.getByText('50')).toBeInTheDocument()
    expect(screen.getAllByRole('row')).toHaveLength(3)
  })
})
