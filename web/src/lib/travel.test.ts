import { describe, expect, it } from 'vitest'
import { DETOUR, estimateMinutes, formatMinutes, SPEED_KMH, scaleAreaMinutes, tripFor, tripText, type AreaTimes } from './travel'
import { sortRows } from './sorts'
import type { Listing } from './types'

const home = { label: 'Office', lat: 22.5726, lng: 88.3639 }

describe('estimates', () => {
  it('stretches the straight line and divides by city speed', () => {
    // 5 km straight, x1.35 detour, 22 km/h
    expect(estimateMinutes(5000, 'drive')).toBeCloseTo(((5 * DETOUR) / SPEED_KMH.drive) * 60)
    expect(estimateMinutes(1000, 'walk')).toBeGreaterThan(estimateMinutes(1000, 'bike'))
    expect(estimateMinutes(1000, 'bike')).toBeGreaterThan(estimateMinutes(1000, 'drive'))
  })
  it('scales an area time by distance but clamps it to 0.7 to 1.4', () => {
    expect(scaleAreaMinutes(30, 5000, 5000)).toBe(30)
    expect(scaleAreaMinutes(30, 100, 5000)).toBeCloseTo(21) // very near: not below 70%
    expect(scaleAreaMinutes(30, 50_000, 5000)).toBeCloseTo(42) // far: not above 140%
    expect(scaleAreaMinutes(30, 4000, 5000)).toBeCloseTo(24)
    expect(scaleAreaMinutes(30, 9000, 100)).toBe(30) // next to the area's middle the ratio means nothing
  })
  it('words times without false precision', () => {
    expect(formatMinutes(7.4)).toBe('7 min')
    expect(formatMinutes(23)).toBe('25 min')
    expect(formatMinutes(63)).toBe('1 h 5 min')
    expect(formatMinutes(120)).toBe('2 h')
  })
})

describe('tripFor', () => {
  const l = { lat: 22.5, lng: 88.31, area_slug: 'behala' }
  it('uses the routed area time, scaled, when we have it', () => {
    const times: AreaTimes = new Map([['behala', { minutes: 40, metres: 12000 }]])
    const t = tripFor(l, home, 'drive', times)!
    expect(t.quality).toBe('about')
    expect(t.minutes).toBeGreaterThanOrEqual(28)
    expect(t.minutes).toBeLessThanOrEqual(56)
    expect(tripText(t, 'drive')).toMatch(/^≈ \d+ min drive$/)
  })
  it('falls back to a labelled estimate when the proxy is down', () => {
    const t = tripFor(l, home, 'walk', null)!
    expect(t.quality).toBe('rough estimate')
    expect(t.minutes).toBeGreaterThan(30)
  })
  it('has no trip without a pin', () => {
    expect(tripFor({ lat: null, lng: null, area_slug: 'behala' }, home, 'drive', null)).toBeNull()
  })
})

describe('sorting by shortest trip', () => {
  const L = (id: string, lat: number | null, lng: number | null): Listing =>
    ({ id, source: 'magicbricks', kind: '1bhk', rent: 9000, area_slug: null, lat, lng, posted_at: '2026-11-20T00:00:00Z' }) as Listing
  it('orders by minutes when given, with unknowns last', () => {
    const rows = [L('far', 22.5, 88.3), L('none', null, null), L('near', 22.57, 88.36)]
    const mins: Record<string, number> = { far: 50, near: 10 }
    const out = sortRows(rows, 'near', null, home, (l) => mins[l.id!] ?? null)
    expect(out.map((r) => r.id)).toEqual(['near', 'far', 'none'])
  })
  it('a shorter trip can beat a shorter straight line', () => {
    const rows = [L('close-but-slow', 22.572, 88.364), L('farther-but-fast', 22.5, 88.4)]
    const mins: Record<string, number> = { 'close-but-slow': 45, 'farther-but-fast': 20 }
    expect(sortRows(rows, 'near', null, home, (l) => mins[l.id!]).map((r) => r.id)).toEqual(['farther-but-fast', 'close-but-slow'])
  })
  it('without trip times it falls back to straight-line distance', () => {
    const rows = [L('far', 22.5, 88.3), L('near', 22.57, 88.36)]
    expect(sortRows(rows, 'near', null, home).map((r) => r.id)).toEqual(['near', 'far'])
  })
})
