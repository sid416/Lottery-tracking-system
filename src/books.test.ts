import { describe, expect, it } from 'vitest'
import { addBook, loadBooks, parseBarcode, saveBooks, type Book } from './books'
import { normalizeGameNumber, validateGame, type Game } from './games'

const games: Game[] = [
  { number: '1975', name: 'Sample Crossword', priceCents: 500, ticketsPerBook: 60 },
  { number: '90002', name: 'Sample Millions', priceCents: 1000, ticketsPerBook: 30 },
]
const DATE = '2026-12-19'

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    map,
  }
}

describe('normalizeGameNumber / digits-only games', () => {
  it('strips leading zeros, rejects non-digits', () => {
    expect(normalizeGameNumber('01975')).toBe('1975')
    expect(normalizeGameNumber('1975')).toBe('1975')
    expect(normalizeGameNumber(' 90001 ')).toBe('90001')
    for (const bad of ['', '19a5', '19-75', '  ']) expect(normalizeGameNumber(bad)).toBeNull()
  })
  it('validateGame rejects letters and normalizes leading zeros', () => {
    const base = { name: 'X', price: '5', ticketsPerBook: '60' }
    expect('errors' in validateGame({ ...base, number: '19A5' }, [])).toBe(true)
    expect(validateGame({ ...base, number: '01975' }, [])).toEqual({
      game: { number: '1975', name: 'X', priceCents: 500, ticketsPerBook: 60 },
    })
    // 01975 and 1975 are the same game: duplicate across spellings
    expect('errors' in validateGame({ ...base, number: '01975' }, games)).toBe(true)
  })
  it('enforces sane caps', () => {
    const base = { number: '1234', name: 'X', price: '5', ticketsPerBook: '60' }
    expect('errors' in validateGame({ ...base, number: '12345678901' }, [])).toBe(true)
    expect('errors' in validateGame({ ...base, name: 'x'.repeat(81) }, [])).toBe(true)
    expect('errors' in validateGame({ ...base, price: '1000.01' }, [])).toBe(true)
    expect('errors' in validateGame({ ...base, ticketsPerBook: '1001' }, [])).toBe(true)
  })
})

describe('parseBarcode', () => {
  it('parses dashed, with or without printed leading zero', () => {
    expect(parseBarcode('01975-111222-035')).toEqual({ gameNumber: '1975', serial: '111222', ticket: 35 })
    expect(parseBarcode('1975-111222-035')).toEqual({ gameNumber: '1975', serial: '111222', ticket: 35 })
    expect(parseBarcode(' 90002-000001-000 ')).toEqual({ gameNumber: '90002', serial: '000001', ticket: 0 })
  })
  it('parses undashed scanner output (13 and 14 digits)', () => {
    expect(parseBarcode('1975111222035')).toEqual({ gameNumber: '1975', serial: '111222', ticket: 35 })
    expect(parseBarcode('01975111222035')).toEqual({ gameNumber: '1975', serial: '111222', ticket: 35 })
  })
  it('rejects malformed barcodes instead of guessing', () => {
    for (const bad of ['', 'abc', '1975-11122-035', '1975-111222-35', '1975-111222',
      '197511122203', '197511122203555', '1975_111222_035', '1975-11122a-035', '-111222-035'])
      expect(parseBarcode(bad)).toBeNull()
  })
})

describe('addBook', () => {
  it('adds an inventory book with game, serial, date, status', () => {
    expect(addBook([], games, '01975-111222-000', DATE)).toEqual({
      book: { gameNumber: '1975', serial: '111222', status: 'inventory', receivedDate: DATE, receivedTicket: 0 },
    })
  })
  it('rejects unknown game, duplicate book, malformed, impossible ticket', () => {
    const existing: Book[] = [
      { gameNumber: '1975', serial: '111222', status: 'inventory', receivedDate: DATE, receivedTicket: 0 },
    ]
    const msg = (r: ReturnType<typeof addBook>) => ('errors' in r ? r.errors.join(' ') : '')
    expect(msg(addBook([], games, '1234-111222-000', DATE))).toMatch(/unknown game/i)
    expect(msg(addBook(existing, games, '1975-111222-010', DATE))).toMatch(/already/i)
    expect(msg(addBook([], games, 'garbage', DATE))).toMatch(/barcode/i)
    expect(msg(addBook([], games, '1975-999999-060', DATE))).toMatch(/ticket/i)
    expect('book' in addBook([], games, '1975-999999-059', DATE)).toBe(true)
  })
})

describe('books repository', () => {
  const book: Book = { gameNumber: '1975', serial: '111222', status: 'inventory', receivedDate: DATE, receivedTicket: 0 }
  it('round-trips, empty when nothing stored', () => {
    const s = fakeStorage()
    expect(loadBooks(s)).toEqual([])
    saveBooks(s, [book])
    expect(loadBooks(s)).toEqual([book])
  })
  it('survives corrupt data and preserves a backup', () => {
    const s = fakeStorage()
    saveBooks(s, [])
    const key = [...s.map.keys()][0]
    s.map.set(key, '{nope')
    expect(loadBooks(s)).toEqual([])
    expect(s.map.get(key + '.backup')).toBe('{nope')
    s.map.set(key, JSON.stringify([{ gameNumber: 1 }, book, book]))
    expect(loadBooks(s)).toEqual([book])
  })
  it('reports storage failure instead of throwing', () => {
    const broken = { getItem: () => { throw new Error('x') }, setItem: () => { throw new Error('x') } }
    expect(loadBooks(broken)).toEqual([])
    expect(saveBooks(broken, [book])).toBe(false)
  })
})

import { gameEditConflict } from './books'
import { loadGames, saveGames } from './games'

describe('review fixes: data integrity', () => {
  it('legacy 01975 and 1975 collapse to one normalized game on load', () => {
    const s = fakeStorage()
    saveGames(s, [
      { number: '01975', name: 'A', priceCents: 500, ticketsPerBook: 60 },
      { number: '1975', name: 'B', priceCents: 1000, ticketsPerBook: 30 },
      { number: '19A5', name: 'C', priceCents: 500, ticketsPerBook: 60 },
    ])
    expect(loadGames(s)).toEqual([{ number: '1975', name: 'A', priceCents: 500, ticketsPerBook: 60 }])
  })
  it('renumbering or shrinking a game with books is blocked', () => {
    const books: Book[] = [{ gameNumber: '1975', serial: '111222', status: 'inventory', receivedDate: DATE, receivedTicket: 59 }]
    const g: Game = { number: '1975', name: 'A', priceCents: 500, ticketsPerBook: 60 }
    expect(gameEditConflict(books, '1975', { ...g, number: '1976' })).toMatch(/renumber/i)
    expect(gameEditConflict(books, '1975', { ...g, ticketsPerBook: 30 })).toMatch(/shrink/i)
    expect(gameEditConflict(books, '1975', g)).toBeNull()
    expect(gameEditConflict([], '1975', { ...g, number: '1976' })).toBeNull()
  })
  it('stored books are canonicalized and junk fields dropped', () => {
    const s = fakeStorage()
    saveBooks(s, [])
    const key = [...s.map.keys()][0]
    s.map.set(key, JSON.stringify([
      { gameNumber: '01975', serial: '111222', status: 'inventory', receivedDate: DATE, receivedTicket: 0, junk: 'x'.repeat(100) },
      { gameNumber: '1975', serial: '111222', status: 'inventory', receivedDate: DATE, receivedTicket: 0 },
    ]))
    expect(loadBooks(s)).toEqual([{ gameNumber: '1975', serial: '111222', status: 'inventory', receivedDate: DATE, receivedTicket: 0 }])
  })
})
