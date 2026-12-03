/** Every way the list can be ordered. Pure functions, so the sample and the live data sort alike. */
import type { RentStat } from './data'
import type { Sort } from './filters'
import { metres } from './places'
import { byScore, MIN_COMPARE, ODD_RATIO } from './score'
import type { Listing } from './types'

export const SORT_LABEL: Record<Sort, string> = {
  best: 'Best match',
  new: 'Newest first',
  cheap: 'Lowest rent first',
  pricey: 'Highest rent first',
  value: 'Most below typical rent',
  persqft: 'Lowest rent per sq ft',
  big: 'Biggest first',
  metro: 'Closest to a metro',
  near: 'Shortest trip to your place',
}

/** Sorts the database can do itself; the rest are worked out here over every matching listing. */
export const SERVER_SORTS: Sort[] = ['new', 'cheap', 'pricey', 'big', 'metro']

type Origin = { lat: number; lng: number } | null

/** Ascending by `key`; rows where it is unknown go to the end, newest first among themselves. */
function by<T extends Listing>(rows: T[], key: (l: T) => number | null | undefined): T[] {
  const k = new Map(rows.map((r) => [r, key(r)]))
  return [...rows].sort((a, b) => {
    const x = k.get(a), y = k.get(b)
    const xu = x == null || !Number.isFinite(x), yu = y == null || !Number.isFinite(y)
    if (xu || yu) return xu === yu ? (b.posted_at ?? '').localeCompare(a.posted_at ?? '') : xu ? 1 : -1
    return x! - y! || (b.posted_at ?? '').localeCompare(a.posted_at ?? '')
  })
}

/** Outside this, the size or the rent was typed wrong (Kolkata rents run about ₹6 to ₹70 a sq ft). */
const PER_SQFT_RANGE = [3, 200] as const

/** Rent per sq ft a month; not for beds in a PG or a shared room, or sizes that can't be right. */
export function perSqft(l: Pick<Listing, 'rent' | 'size_sqft' | 'kind'>): number | null {
  if (!l.size_sqft || l.size_sqft < 100 || l.kind === 'pg' || l.kind === 'shared') return null
  const v = l.rent / l.size_sqft
  return v >= PER_SQFT_RANGE[0] && v <= PER_SQFT_RANGE[1] ? v : null
}

/** How far under (negative) or over the typical rent of the same type in the same area. */
export function belowTypical(l: Listing, stats: Map<string, RentStat> | null): number | null {
  const s = l.area_slug ? stats?.get(`${l.area_slug}|${l.kind}`) : undefined
  if (!s || s.listings < MIN_COMPARE) return null
  // A rent far from typical is more likely a typo than a bargain: don't put it on top.
  if (l.rent >= s.median * ODD_RATIO || l.rent * ODD_RATIO <= s.median) return null
  return (l.rent - s.median) / s.median
}

/** Minutes from the person's place to a listing, when known. */
export type TripMinutes = ((l: Listing) => number | null) | null

export function sortRows<T extends Listing>(rows: T[], sort: Sort, stats: Map<string, RentStat> | null, origin: Origin = null, tripMin: TripMinutes = null): T[] {
  switch (sort) {
    case 'best':
      return byScore(rows, stats)
    case 'cheap':
      return by(rows, (l) => l.rent)
    case 'pricey':
      return by(rows, (l) => -l.rent)
    case 'value':
      return by(rows, (l) => belowTypical(l, stats))
    case 'persqft':
      return by(rows, perSqft)
    case 'big':
      return by(rows, (l) => (l.size_sqft ? -l.size_sqft : null))
    case 'metro':
      return by(rows, (l) => l.metro_m)
    case 'near':
      if (!origin) return byScore(rows, stats)
      // Shortest trip when trip times are known (routed area times, or estimates); else the straight line.
      return by(rows, (l) => (tripMin ? tripMin(l) : l.lat == null || l.lng == null ? null : metres(origin.lat, origin.lng, l.lat, l.lng)))
    default:
      return by(rows, (l) => (l.posted_at ? -new Date(l.posted_at).getTime() : null))
  }
}
