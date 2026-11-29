/**
 * The Rent Finder score: one number out of 10 that ranks listings for "Best match".
 * It is made only from facts every listing row carries, so the map's pins and the list
 * rank the same way, and the card shows exactly how it was worked out.
 */
import type { RentStat } from './data'
import type { Listing } from './types'

/** Three times the middle rent, or a third of it: more likely a typo or a sale price than a real rent. */
export const ODD_RATIO = 3
/** Fewer listings than this to compare with, and "typical" means little. */
export const MIN_COMPARE = 5

export type PartId = 'value' | 'around' | 'listing'
export interface Part {
  id: PartId
  label: string
  weight: number
  /** 0 to 10, or null when we can't tell (it then counts as an average 5, so nothing wins by being unknown). */
  score: number | null
  why: string
}
export interface Score {
  total: number
  parts: Part[]
}

export const WEIGHTS: Record<PartId, number> = { value: 0.4, around: 0.35, listing: 0.25 }
export const RECIPE = 'Rent against similar places nearby 40%, getting around 35%, how complete and fresh the listing is 25%.'

/** What a part we can't judge counts as. */
const UNKNOWN = 5
const clamp = (n: number) => Math.max(0, Math.min(10, n))
const round1 = (n: number) => Math.round(n * 10) / 10
/** 10 at `best` metres or closer, 0 at `worst` or further, straight line between. */
const closeness = (m: number, best: number, worst: number) => clamp(((worst - m) / (worst - best)) * 10)

type Row = Pick<Listing, 'kind' | 'rent' | 'area_slug' | 'metro_m' | 'rail_m' | 'hospital_m' | 'poster_kind' | 'size_sqft' | 'furnishing' | 'posted_at' | 'loc_approx'>

function value(l: Row, stats: Map<string, RentStat> | null): Part {
  const base = { id: 'value' as const, label: 'Value', weight: WEIGHTS.value }
  const s = l.area_slug ? stats?.get(`${l.area_slug}|${l.kind}`) : undefined
  if (!s || s.listings < MIN_COMPARE) return { ...base, score: null, why: 'Too few similar listings nearby to compare' }
  if (l.rent >= s.median * ODD_RATIO || l.rent * ODD_RATIO <= s.median) return { ...base, score: 0, why: 'Rent is far from similar places: check it' }
  // 25% under the middle rent scores 10, the middle 5, 25% over it 0.
  const pct = (s.median - l.rent) / s.median
  const score = clamp(5 + pct * 20)
  const why = Math.abs(pct) < 0.08 ? 'About the usual rent here' : pct > 0 ? `${Math.round(pct * 100)}% under the usual rent here` : `${Math.round(-pct * 100)}% over the usual rent here`
  return { ...base, score, why }
}

function around(l: Row): Part {
  const base = { id: 'around' as const, label: 'Getting around', weight: WEIGHTS.around }
  const metro = l.metro_m ?? Infinity
  // A railway station helps nearly as much as the metro, but trains are less frequent.
  const rail = (l.rail_m ?? Infinity) * 1.25
  const transit = Math.min(metro, rail)
  const hospital = l.hospital_m
  if (!Number.isFinite(transit) && hospital == null) return { ...base, score: null, why: 'Location not known closely enough' }
  const t = Number.isFinite(transit) ? closeness(transit, 400, 3000) : 0
  const h = hospital == null ? t : closeness(hospital, 500, 4000)
  const parts: string[] = []
  if (l.metro_m != null && l.metro_m <= 1500) parts.push(`metro ${dist(l.metro_m)}`)
  if (l.rail_m != null && l.rail_m <= 1500) parts.push(`station ${dist(l.rail_m)}`)
  if (hospital != null && hospital <= 2000) parts.push(`hospital ${dist(hospital)}`)
  return { ...base, score: t * 0.8 + h * 0.2, why: parts.length ? capital(parts.join(', ')) : 'No metro or station within 1.5 km' }
}

function listing(l: Row, now: number): Part {
  let s = 0
  const good: string[] = []
  if (l.poster_kind === 'owner' || l.poster_kind === 'tenant') (s += 3), good.push('owner')
  else if (l.poster_kind == null) s += 1.5
  if (l.size_sqft) (s += 2), good.push('size given')
  if (l.furnishing) s += 1
  if (!l.loc_approx) s += 1
  const days = l.posted_at ? (now - new Date(l.posted_at).getTime()) / 86_400_000 : null
  if (days == null) s += 1
  else if (days <= 3) (s += 3), good.push('posted this week')
  else if (days <= 10) (s += 2), good.push('recent')
  else if (days <= 21) s += 1
  return { id: 'listing', label: 'Listing', weight: WEIGHTS.listing, score: clamp(s), why: good.length ? capital(good.join(', ')) : 'Few details, or posted a while ago' }
}

export function scoreOf(l: Row, stats: Map<string, RentStat> | null, now = Date.now()): Score {
  const parts = [value(l, stats), around(l), listing(l, now)]
  const total = parts.reduce((a, p) => a + (p.score ?? UNKNOWN) * p.weight, 0)
  return { total: round1(total), parts: parts.map((p) => ({ ...p, score: p.score == null ? null : round1(p.score) })) }
}

/** Highest score first; ties go to the newer post. */
export function byScore<T extends Row>(rows: T[], stats: Map<string, RentStat> | null, now = Date.now()): T[] {
  const s = new Map(rows.map((r) => [r, scoreOf(r, stats, now).total]))
  return [...rows].sort((a, b) => s.get(b)! - s.get(a)! || (b.posted_at ?? '').localeCompare(a.posted_at ?? ''))
}

function dist(m: number) {
  return m < 1000 ? `${Math.max(50, Math.round(m / 50) * 50)} m` : `${(m / 1000).toFixed(1)} km`
}
function capital(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}
