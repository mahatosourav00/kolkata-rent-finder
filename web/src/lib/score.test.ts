import { describe, expect, it } from 'vitest'
import type { RentStat } from './data'
import { byScore, scoreOf } from './score'
import type { Listing } from './types'

const now = Date.parse('2026-11-29T12:00:00Z')
const L = (o: Partial<Listing>): Listing =>
  ({ source: 'magicbricks', kind: '1bhk', rent: 10000, area_slug: 'behala', posted_at: '2026-11-28T12:00:00Z', ...o }) as Listing
const stats = new Map<string, RentStat>([['behala|1bhk', { area_slug: 'behala', kind: '1bhk', listings: 20, p25: 8000, median: 10000, p75: 12000 }]])

describe('Rent Finder score', () => {
  it('stays between 0 and 10 and lists its three parts', () => {
    const s = scoreOf(L({ metro_m: 300, hospital_m: 400, poster_kind: 'owner', size_sqft: 600, furnishing: 'semi' }), stats, now)
    expect(s.total).toBeGreaterThan(0)
    expect(s.total).toBeLessThanOrEqual(10)
    expect(s.parts.map((p) => p.id)).toEqual(['value', 'around', 'listing'])
  })
  it('rewards a cheaper rent for the same place', () => {
    expect(scoreOf(L({ rent: 8000 }), stats, now).total).toBeGreaterThan(scoreOf(L({ rent: 12000 }), stats, now).total)
  })
  it('rewards being near the metro', () => {
    expect(scoreOf(L({ metro_m: 400 }), stats, now).total).toBeGreaterThan(scoreOf(L({ metro_m: 2500 }), stats, now).total)
  })
  it('gives an unbelievable rent no value points', () => {
    expect(scoreOf(L({ rent: 40000 }), stats, now).parts[0].score).toBe(0)
  })
  it('counts value as average when there is nothing to compare with, so being unknown never wins', () => {
    const s = scoreOf(L({ area_slug: 'joka' }), stats, now)
    expect(s.parts[0].score).toBeNull()
    expect(s.total).toBe(scoreOf(L({ rent: 10000 }), stats, now).total)
  })
  it('sorts best first', () => {
    const a = L({ rent: 12000 })
    const b = L({ rent: 8000, metro_m: 300 })
    expect(byScore([a, b], stats, now)[0]).toBe(b)
  })
})
