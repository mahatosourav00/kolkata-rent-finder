import { describe, expect, it } from 'vitest'
import type { RentStat } from './data'
import { belowTypical, perSqft, sortRows } from './sorts'
import type { Listing } from './types'

const L = (o: Partial<Listing>): Listing =>
  ({ id: o.id ?? String(Math.random()), source: 'magicbricks', kind: '1bhk', rent: 10000, area_slug: 'behala', posted_at: '2026-11-20T00:00:00Z', ...o }) as Listing
const stats = new Map<string, RentStat>([['behala|1bhk', { area_slug: 'behala', kind: '1bhk', listings: 20, p25: 8000, median: 10000, p75: 12000 }]])
const ids = (rows: Listing[]) => rows.map((r) => r.id)

describe('sorting', () => {
  it('orders by rent both ways', () => {
    const rows = [L({ id: 'a', rent: 9000 }), L({ id: 'b', rent: 15000 }), L({ id: 'c', rent: 7000 })]
    expect(ids(sortRows(rows, 'cheap', stats))).toEqual(['c', 'a', 'b'])
    expect(ids(sortRows(rows, 'pricey', stats))).toEqual(['b', 'a', 'c'])
  })
  it('puts unknown sizes and distances last', () => {
    const rows = [L({ id: 'a' }), L({ id: 'b', size_sqft: 900, metro_m: 1200 }), L({ id: 'c', size_sqft: 500, metro_m: 300 })]
    expect(ids(sortRows(rows, 'big', stats))).toEqual(['b', 'c', 'a'])
    expect(ids(sortRows(rows, 'metro', stats))).toEqual(['c', 'b', 'a'])
  })
  it('ranks rent per sq ft, leaving out beds in a PG', () => {
    expect(perSqft(L({ rent: 10000, size_sqft: 500 }))).toBe(20)
    expect(perSqft(L({ kind: 'pg', size_sqft: 100 }))).toBeNull()
    expect(perSqft(L({ rent: 8500, size_sqft: 5382 }))).toBeNull() // a size typed wrong
    const rows = [L({ id: 'a', rent: 12000, size_sqft: 400 }), L({ id: 'b', rent: 12000, size_sqft: 800 }), L({ id: 'c', kind: 'pg', size_sqft: 200 })]
    expect(ids(sortRows(rows, 'persqft', stats))).toEqual(['b', 'a', 'c'])
  })
  it('puts the biggest drop below typical first, but never a suspicious price', () => {
    expect(belowTypical(L({ rent: 8000 }), stats)).toBeCloseTo(-0.2)
    expect(belowTypical(L({ rent: 3000 }), stats)).toBeNull()
    const rows = [L({ id: 'a', rent: 9500 }), L({ id: 'b', rent: 3000 }), L({ id: 'c', rent: 8000 })]
    expect(ids(sortRows(rows, 'value', stats))).toEqual(['c', 'a', 'b'])
  })
  it('sorts newest first by default', () => {
    const rows = [L({ id: 'a', posted_at: '2026-11-01T00:00:00Z' }), L({ id: 'b', posted_at: '2026-11-25T00:00:00Z' })]
    expect(ids(sortRows(rows, 'new', stats))).toEqual(['b', 'a'])
  })
})
