import { describe, expect, it } from 'vitest'
import { matches, MAX_AGE_DAYS, readFilters, writeFilters } from './filters'
import { connectivity, distance, loadPlaces, metres, nearbyFrom, walk } from './places'
import type { Listing } from './types'

describe('distances', () => {
  it('rounds so it never sounds too exact', () => {
    expect(distance(12)).toBe('about 50 m')
    expect(distance(437)).toBe('about 450 m')
    expect(distance(1234)).toBe('about 1.2 km')
    expect(distance(990)).toBe('about 1.0 km')
  })
  it('estimates walking time with a street detour, and gives up past 25 minutes', () => {
    expect(walk(400)).toBe('7 min walk')
    expect(walk(2000)).toBe('')
  })
  it('measures about 1.1 km per 0.01 degree of latitude', () => {
    expect(Math.round(metres(22.5, 88.3, 22.51, 88.3))).toBe(1112)
  })
})

describe('nearby', async () => {
  const idx = await loadPlaces()
  it('finds Park Street metro from a pin just north of it', () => {
    const n = nearbyFrom(idx, 22.5581, 88.3501)
    expect(n.closest.metro?.name).toBe('Park Street')
    expect(n.closest.metro!.m).toBeGreaterThan(250)
    expect(n.closest.metro!.m).toBeLessThan(450)
    expect(connectivity(n)).toMatch(/^Well connected: metro/)
  })
  it('says nothing about connections where none are mapped', () => {
    const n = nearbyFrom(idx, 22.31, 88.62)
    expect(n.closest.metro).toBeUndefined()
  })
})

describe('near filters', () => {
  const base = { kind: '1bhk', rent: 9000, source: 'magicbricks', area_slug: 'behala' } as Listing
  it('round-trips through the URL', () => {
    const f = readFilters(new URLSearchParams('near=metro,hospital,bogus'))
    expect(f.near).toEqual(['metro', 'hospital'])
    expect(writeFilters(f).get('near')).toBe('metro,hospital')
  })
  it('keeps only listings close enough', () => {
    const f = readFilters(new URLSearchParams('near=metro'))
    expect(matches({ ...base, metro_m: 800 }, f)).toBe(true)
    expect(matches({ ...base, metro_m: 1500 }, f)).toBe(false)
    expect(matches({ ...base, metro_m: null }, f)).toBe(false)
  })
})

describe('area counts and trips', async () => {
  const idx = await loadPlaces()
  const { countWithin } = await import('./places')
  const { hubTrips } = await import('./hubs')
  it('counts metro stations around Park Street', () => {
    const c = countWithin(idx, 22.553, 88.353, 1500)
    expect(c.counts.metro).toBeGreaterThanOrEqual(2)
    expect(c.closest.metro?.name).toBeTruthy()
  })
  it('lists hubs nearest first with a route link', () => {
    const t = hubTrips('behala', 22.5, 88.31)
    expect(t[0].metres).toBeLessThanOrEqual(t[1].metres)
    expect(t[0].route).toContain('travelmode=transit')
    expect(t.every((x) => x.driveMin === null)).toBe(true)
  })
})

describe('old listings', () => {
  const now = Date.parse('2026-11-29T00:00:00Z')
  const f = readFilters(new URLSearchParams(''))
  const at = (days: number) => ({ kind: '1bhk', rent: 9000, source: 'magicbricks', posted_at: new Date(now - days * 86_400_000).toISOString() }) as Listing
  it('hides listings first posted more than the cut-off ago, keeps undated ones', () => {
    expect(matches(at(MAX_AGE_DAYS - 1), f, now)).toBe(true)
    expect(matches(at(MAX_AGE_DAYS + 1), f, now)).toBe(false)
    expect(matches({ ...at(0), posted_at: null }, f, now)).toBe(true)
  })
})

describe('budget range and must-haves', () => {
  const base = { kind: '2bhk', source: 'magicbricks', posted_at: null } as unknown as Listing
  it('keeps rents inside the range', () => {
    const f = readFilters(new URLSearchParams('min=10000&max=20000'))
    expect(matches({ ...base, rent: 9000 }, f)).toBe(false)
    expect(matches({ ...base, rent: 15000 }, f)).toBe(true)
    expect(matches({ ...base, rent: 25000 }, f)).toBe(false)
    expect(writeFilters(f).toString()).toBe('min=10000&max=20000')
  })
  it('needs every picked facility, read from amenities, terms and parking', () => {
    const f = readFilters(new URLSearchParams('has=lift,parking,bogus'))
    expect(f.has).toEqual(['lift', 'parking'])
    const l = { ...base, rent: 1, details: { amenities: ['Service/Goods Lift', 'Visitor Parking'] } } as Listing
    expect(matches(l, f)).toBe(false)
    expect(matches({ ...l, details: { ...l.details, parking: '1 Covered' } }, f)).toBe(true)
  })
})
