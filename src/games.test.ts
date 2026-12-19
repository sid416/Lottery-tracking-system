import { describe, expect, it } from 'vitest'
import {
  loadGames,
  parsePriceToCents,
  saveGames,
  sortedGames,
  validateGame,
  type Game,
} from './games'

const sample: Game = { number: '90001', name: 'Sample Crossword', priceCents: 500, ticketsPerBook: 60 }
const input = { number: '90002', name: 'Sample Millions', price: '10.00', ticketsPerBook: '30' }

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    map,
  }
}

describe('parsePriceToCents (integer cents, never float dollars)', () => {
  it('parses whole and decimal dollars to integer cents', () => {
    expect(parsePriceToCents('5')).toBe(500)
    expect(parsePriceToCents('5.00')).toBe(500)
    expect(parsePriceToCents('0.50')).toBe(50)
    expect(parsePriceToCents('19.99')).toBe(1999)
    expect(Number.isInteger(parsePriceToCents('19.99'))).toBe(true)
  })
  it('rejects zero, negative, malformed, and >2 decimal places', () => {
    for (const bad of ['0', '0.00', '-5', 'abc', '5.999', '', '5,00', '1e3', 'Infinity'])
      expect(parsePriceToCents(bad)).toBeNull()
  })
})

describe('validateGame', () => {
  it('accepts a valid game and trims fields', () => {
    const r = validateGame({ ...input, number: ' 90002 ', name: ' Sample Millions ' }, [sample])
    expect(r).toEqual({ game: { number: '90002', name: 'Sample Millions', priceCents: 1000, ticketsPerBook: 30 } })
  })
  it('rejects duplicate number', () => {
    const r = validateGame({ ...input, number: '90001' }, [sample])
    expect('errors' in r && r.errors.join(' ')).toMatch(/already exists/i)
  })
  it('rejects empty number, empty name, bad price, non-integer/non-positive tickets', () => {
    const cases = [
      { ...input, number: '  ' },
      { ...input, name: '' },
      { ...input, price: '0' },
      { ...input, price: '-1' },
      { ...input, ticketsPerBook: '2.5' },
      { ...input, ticketsPerBook: '0' },
      { ...input, ticketsPerBook: '-3' },
      { ...input, ticketsPerBook: 'abc' },
    ]
    for (const c of cases) expect('errors' in validateGame(c, [sample])).toBe(true)
  })
  it('edit: keeping own number is fine, taking another game number is not', () => {
    const other: Game = { number: '90003', name: 'Other', priceCents: 2000, ticketsPerBook: 20 }
    expect('game' in validateGame({ ...input, number: '90001' }, [sample, other], '90001')).toBe(true)
    expect('errors' in validateGame({ ...input, number: '90003' }, [sample, other], '90001')).toBe(true)
  })
})

describe('repository', () => {
  it('round-trips through storage with integer cents', () => {
    const s = fakeStorage()
    saveGames(s, [sample])
    expect(loadGames(s)).toEqual([sample])
    expect([...s.map.values()][0]).toContain('"priceCents":500')
  })
  it('seeds fictional samples only when nothing is stored', () => {
    const s = fakeStorage()
    const seeded = loadGames(s)
    expect(seeded.length).toBeGreaterThan(0)
    expect(seeded.every((g) => /sample/i.test(g.name))).toBe(true)
    const empty = fakeStorage()
    saveGames(empty, [])
    expect(loadGames(empty)).toEqual([])
  })
  it('does not crash on corrupt or wrong-shaped stored data', () => {
    const s = fakeStorage()
    saveGames(s, [])
    const key = [...s.map.keys()][0]
    s.map.set(key, '{not json')
    expect(loadGames(s)).toEqual([])
    s.map.set(key, JSON.stringify([{ number: 1, priceCents: 5.5 }, sample, 'junk']))
    expect(loadGames(s)).toEqual([sample])
  })
  it('sorts by number without mutating', () => {
    const a: Game = { ...sample, number: '90009' }
    const b: Game = { ...sample, number: '90001' }
    const list = [a, b]
    expect(sortedGames(list).map((g) => g.number)).toEqual(['90001', '90009'])
    expect(list[0]).toBe(a)
  })
})
