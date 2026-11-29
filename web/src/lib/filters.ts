import { facilitiesOf, isFacility, type Facility } from './facilities'
import type { Kind, Listing, Source } from './types'

/** Search state lives in the URL so a search can be shared on WhatsApp as a link. */
export interface Filters {
  kind: Kind | null
  min: number | null
  max: number | null
  area: string | null
  gender: 'male' | 'female' | null
  furnishing: 'unfurnished' | 'semi' | 'full' | null
  ownerOnly: boolean
  days: number | null
  source: Source | null
  near: Near[]
  has: Facility[]
  sort: Sort
}

export type Sort = 'best' | 'new' | 'cheap' | 'pricey' | 'value' | 'persqft' | 'big' | 'metro' | 'near'
const SORTS: Sort[] = ['best', 'new', 'cheap', 'pricey', 'value', 'persqft', 'big', 'metro', 'near']

/** "Near" filters and how close counts as near. */
export const NEAR = { metro: 1000, rail: 1000, hospital: 2000 } as const
export type Near = keyof typeof NEAR
const isNear = (s: string): s is Near => s in NEAR

/** Listings first posted longer ago than this are hidden (the collector also skips them). */
export const MAX_AGE_DAYS = 45

export const BUDGET_STEPS = [3000, 5000, 7500, 10000, 12500, 15000, 20000, 25000, 30000, 40000, 60000]

export function readFilters(p: URLSearchParams): Filters {
  const num = (k: string) => {
    const v = Number(p.get(k))
    return Number.isFinite(v) && v > 0 ? v : null
  }
  return {
    kind: (p.get('kind') as Kind) || null,
    min: num('min'),
    max: num('max'),
    area: p.get('area') || null,
    gender: (p.get('gender') as Filters['gender']) || null,
    furnishing: (p.get('furnishing') as Filters['furnishing']) || null,
    ownerOnly: p.get('owner') === '1',
    days: num('days'),
    source: (p.get('source') as Source) || null,
    near: (p.get('near') ?? '').split(',').filter(isNear),
    has: (p.get('has') ?? '').split(',').filter(isFacility),
    sort: SORTS.includes(p.get('sort') as Sort) ? (p.get('sort') as Sort) : 'best',
  }
}

export function writeFilters(f: Filters, base?: URLSearchParams): URLSearchParams {
  const p = new URLSearchParams(base)
  const set = (k: string, v: string | number | null | false) => (v ? p.set(k, String(v)) : p.delete(k))
  set('kind', f.kind)
  set('min', f.min)
  set('max', f.max)
  set('area', f.area)
  set('gender', f.gender)
  set('furnishing', f.furnishing)
  set('owner', f.ownerOnly && '1')
  set('days', f.days)
  set('source', f.source)
  set('near', f.near.length > 0 && f.near.join(','))
  set('has', f.has.length > 0 && f.has.join(','))
  set('sort', f.sort !== 'best' && f.sort)
  return p
}

export function countExtra(f: Filters): number {
  return [f.gender, f.furnishing, f.ownerOnly || null, f.days, f.source].filter(Boolean).length + f.near.length + f.has.length
}

/** Client-side filter, used for the offline sample and as the single source of truth for tests. */
export function matches(l: Listing, f: Filters, now = Date.now()): boolean {
  if (f.kind && l.kind !== f.kind) return false
  if (f.min && l.rent < f.min) return false
  if (f.max && l.rent > f.max) return false
  if (f.area && l.area_slug !== f.area) return false
  if (f.gender && l.gender && l.gender !== 'any' && l.gender !== f.gender) return false
  if (f.furnishing && l.furnishing !== f.furnishing) return false
  if (f.ownerOnly && !(l.poster_kind === 'owner' || l.poster_kind === 'tenant')) return false
  if (f.source && l.source !== f.source) return false
  if (l.posted_at && now - new Date(l.posted_at).getTime() > MAX_AGE_DAYS * 86_400_000) return false
  if (f.days && l.posted_at && now - new Date(l.posted_at).getTime() > f.days * 86_400_000) return false
  for (const k of f.near) {
    const m = l[`${k}_m`]
    if (m == null || m > NEAR[k]) return false
  }
  if (f.has.length) {
    const got = facilitiesOf(l)
    if (!f.has.every((x) => got.has(x))) return false
  }
  return true
}
