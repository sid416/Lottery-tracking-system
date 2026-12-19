import { describe, expect, it } from 'vitest'
import { activateBook, loadBooks, locationLabel, saveBooks, type Book } from './books'

const DATE = '2026-12-19'
const inv: Book = { gameNumber: '1975', serial: '111222', status: 'inventory', receivedDate: DATE, receivedTicket: 35 }
const other: Book = { ...inv, serial: '333444', receivedTicket: 0 }
const msg = (r: ReturnType<typeof activateBook>) => ('errors' in r ? r.errors.join(' ') : '')

describe('activateBook', () => {
  it('puts an inventory book on sale with location, date, starting ticket', () => {
    const r = activateBook([inv], '1975-111222', 'green', '7', DATE)
    expect(r).toEqual({ books: [{ ...inv, status: 'active', location: { kind: 'green', slot: 7 },
      activatedDate: DATE, startingTicket: 35, currentTicket: 35 }] })
  })
  it('rejects unknown, non-inventory, occupied, out-of-range', () => {
    const active = (activateBook([inv, other], '1975-111222', 'green', '7', DATE) as { books: Book[] }).books
    expect(msg(activateBook(active, '1975-000000', 'counter', '1', DATE))).toMatch(/no such|unknown/i)
    expect(msg(activateBook(active, '1975-111222', 'counter', '1', DATE))).toMatch(/inventory|active/i)
    expect(msg(activateBook(active, '1975-333444', 'green', '7', DATE))).toMatch(/occupied/i)
    for (const [kind, slot] of [['counter', '69'], ['counter', '0'], ['black', '25'], ['green', '29'],
      ['green', '2.5'], ['green', 'abc'], ['green', '']] as const)
      expect('errors' in activateBook([inv], '1975-111222', kind, slot, DATE)).toBe(true)
    for (const [kind, slot] of [['counter', '68'], ['black', '24'], ['green', '28']] as const)
      expect('books' in activateBook([inv], '1975-111222', kind, slot, DATE)).toBe(true)
  })
  it('a completed book frees its location', () => {
    const done: Book = { ...inv, status: 'completed', location: { kind: 'green', slot: 7 },
      activatedDate: DATE, startingTicket: 0, currentTicket: 60 }
    expect('books' in activateBook([done, other], '1975-333444', 'green', '7', DATE)).toBe(true)
  })
  it('labels locations plainly', () => {
    expect(locationLabel({ kind: 'counter', slot: 12 })).toMatch(/counter.*12/i)
    expect(locationLabel({ kind: 'black', slot: 3 })).toMatch(/black.*3/i)
    expect(locationLabel(undefined)).toBe('—')
  })
  it('active books round-trip; malformed active records are dropped', () => {
    const map = new Map<string, string>()
    const s = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) }
    const active = (activateBook([inv], '1975-111222', 'black', '3', DATE) as { books: Book[] }).books
    saveBooks(s, active)
    expect(loadBooks(s)).toEqual(active)
    const key = [...map.keys()][0]
    map.set(key, JSON.stringify([{ ...inv, status: 'active' },
      { ...active[0], serial: '333444', location: { kind: 'green', slot: 99 } }]))
    expect(loadBooks(s)).toEqual([])
  })
})

import { gameEditConflict } from './books'
describe('review fixes', () => {
  it('slot numbers are row-major R/C', () => {
    expect(locationLabel({ kind: 'green', slot: 7 })).toContain('R2C3')
    expect(locationLabel({ kind: 'black', slot: 24 })).toContain('R6C4')
  })
  it('active current ticket must exist after a game shrink', () => {
    const g = { number: '1975', name: 'A', priceCents: 500, ticketsPerBook: 60 }
    const active: Book = { ...inv, receivedTicket: 0, status: 'active', location: { kind: 'green', slot: 7 },
      activatedDate: DATE, startingTicket: 0, currentTicket: 35 }
    expect(gameEditConflict([active], '1975', { ...g, ticketsPerBook: 35 })).toMatch(/shrink/i)
    expect(gameEditConflict([active], '1975', { ...g, ticketsPerBook: 36 })).toBeNull()
    const done: Book = { ...active, status: 'completed', currentTicket: 60 }
    expect(gameEditConflict([done], '1975', g)).toBeNull()
  })
})
