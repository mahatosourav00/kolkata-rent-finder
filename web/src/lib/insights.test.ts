import { describe, expect, it } from 'vitest'
import type { RentStat } from './data'
import { ago, groupRepeats, priceCheck } from './insights'
import { directionsUrl, km, searchLocal } from './myplace'
import type { Listing } from './types'

const L = (o: Partial<Listing>): Listing =>
  ({ id: String(Math.random()), source: 'magicbricks', kind: '1bhk', rent: 10000, area_slug: 'behala', lat: 22.5, lng: 88.31, ...o }) as Listing

const stats = new Map<string, RentStat>([
  ['behala|1bhk', { area_slug: 'behala', kind: '1bhk', listings: 20, p25: 8000, median: 10000, p75: 12000 }],
  ['joka|1bhk', { area_slug: 'joka', kind: '1bhk', listings: 2, p25: 7000, median: 7000, p75: 7000 }],
])

describe('price check', () => {
  it('calls small differences typical', () => {
    expect(priceCheck(L({ rent: 10500 }), stats)?.tone).toBe('typical')
  })
  it('rounds the gap to the nearest 500', () => {
    const p = priceCheck(L({ rent: 8100 }), stats)!
    expect(p.tone).toBe('below')
    expect(p.short).toBe('₹2,000 below typical')
    expect(priceCheck(L({ rent: 13000 }), stats)!.short).toBe('₹3,000 above typical')
  })
  it('flags rents far from the middle as worth checking', () => {
    expect(priceCheck(L({ rent: 30000 }), stats)?.tone).toBe('odd')
    expect(priceCheck(L({ rent: 3000 }), stats)?.tone).toBe('odd')
    expect(priceCheck(L({ rent: 29000 }), stats)?.tone).toBe('above')
  })
  it('says nothing when too few listings to compare', () => {
    expect(priceCheck(L({ area_slug: 'joka' }), stats)).toBeNull()
  })
})

describe('repeat posts', () => {
  it('groups the same flat posted twice nearby, keeps different flats apart', () => {
    const a = L({ size_sqft: 600 })
    const b = L({ size_sqft: 610, lat: 22.5005 })
    const c = L({ size_sqft: 900 })
    const d = L({ rent: 12000 })
    const g = groupRepeats([a, b, c, d])
    expect(g.map((x) => x.repeats.length)).toEqual([1, 0, 0])
    expect(g[0].main).toBe(a)
  })
  it('does not group flats far apart', () => {
    expect(groupRepeats([L({}), L({ lat: 22.51 })])).toHaveLength(2)
  })
})

describe('wording', () => {
  const now = Date.parse('2026-11-29T12:00:00Z')
  it('says how long ago in plain words', () => {
    expect(ago('2026-11-29T09:00:00Z', now)).toBe('3 hours ago')
    expect(ago('2026-11-28T12:00:00Z', now)).toBe('yesterday')
    expect(ago(null, now)).toBeNull()
  })
  it('rounds commute distances', () => {
    expect(km(6234)).toBe('6.2 km')
    expect(km(420)).toBe('400 m')
    expect(km(980)).toBe('1.0 km')
  })
  it('builds a transit directions link from the flat to the place', () => {
    const u = new URL(directionsUrl({ label: 'Office', lat: 22.57, lng: 88.43 }, 22.5, 88.31))
    expect(u.searchParams.get('origin')).toBe('22.5,88.31')
    expect(u.searchParams.get('destination')).toBe('22.57,88.43')
    expect(u.searchParams.get('travelmode')).toBe('transit')
  })
})

describe('place search', () => {
  it('finds areas and stations by name', async () => {
    const hits = await searchLocal('sector v')
    expect(hits[0].label).toBe('Salt Lake Sector V')
    const st = await searchLocal('park street')
    expect(st.some((h) => h.kind === 'Metro')).toBe(true)
  })
})
