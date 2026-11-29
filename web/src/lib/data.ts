import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { matches, MAX_AGE_DAYS, NEAR, type Filters } from './filters'
import { metres } from './places'
import { byScore } from './score'
import type { Kind, Listing } from './types'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** The app only reads. Without Supabase keys it runs on a bundled sample of real listings. */
export const supabase: SupabaseClient | null = url && anon ? createClient(url, anon) : null
export const isLive = Boolean(supabase)

const COLUMNS =
  'id,source,source_id,source_url,kind,rent,rent_max,deposit,area_slug,locality,lat,lng,furnishing,gender,tenant_pref,poster_kind,size_sqft,food_included,title,notes,available_from,posted_at,status,expires_at,loc_approx,metro_m,rail_m,hospital_m,last_seen_at,details'

export const PAGE = 60

/** Highest believable monthly rent per type; above it is a sale price. Same as RENT_CAP in collector/krf/normalize.py. */
const RENT_CAP: Partial<Record<Kind, number>> = { rk: 40_000, '1bhk': 100_000, '2bhk': 200_000, '3bhk': 300_000, '4bhk': 800_000, pg: 50_000, shared: 50_000 }

let sample: Promise<Listing[]> | null = null
function loadSample(): Promise<Listing[]> {
  sample ??= fetch('/sample-listings.json')
    .then((r) => (r.ok ? r.json() : []))
    .then((rows: Listing[]) => rows.map((r, i) => ({ ...r, id: r.id ?? `sample-${i}` })).filter((r) => r.rent <= (RENT_CAP[r.kind] ?? 5_000_000)))
  return sample
}

export interface SearchResult {
  rows: Listing[]
  total: number
}

type Origin = { lat: number; lng: number } | null

const far = (o: NonNullable<Origin>, l: Pick<Listing, 'lat' | 'lng'>) => (l.lat == null || l.lng == null ? Infinity : metres(o.lat, o.lng, l.lat, l.lng))

export async function searchListings(f: Filters, page = 0, origin: Origin = null): Promise<SearchResult> {
  const near = f.sort === 'near' && origin
  if (!supabase) {
    let all = (await loadSample()).filter((l) => matches(l, f))
    if (near) all.sort((a, b) => far(origin, a) - far(origin, b))
    else if (f.sort === 'cheap') all.sort((a, b) => a.rent - b.rent)
    else if (f.sort === 'best') all = byScore(all, await rentStatsMap())
    else all.sort((a, b) => (b.posted_at ?? '').localeCompare(a.posted_at ?? ''))
    return { rows: all.slice(0, (page + 1) * PAGE), total: all.length }
  }
  if (near || f.sort === 'best') {
    // Rank every matching pin (by distance or by score), then fetch the full rows for this page.
    const all = await mapPoints(f)
    const pts = near ? all.sort((a, b) => far(origin, a) - far(origin, b)) : byScore(all, await rentStatsMap())
    const ids = pts.slice(0, (page + 1) * PAGE).map((p) => p.id!)
    if (ids.length === 0) return { rows: [], total: 0 }
    // Ids go in the address, so ask in batches: a long list makes the request too long.
    const batches = []
    for (let i = 0; i < ids.length; i += 100) batches.push(supabase.from('listings').select(COLUMNS).in('id', ids.slice(i, i + 100)))
    const got: Listing[] = []
    for (const { data, error } of await Promise.all(batches)) {
      if (error) throw error
      got.push(...((data ?? []) as Listing[]))
    }
    const pos = new Map(ids.map((id, i) => [id, i]))
    const rows = got.sort((a, b) => pos.get(a.id!)! - pos.get(b.id!)!)
    return { rows, total: pts.length }
  }
  let q = supabase
    .from('listings')
    .select(COLUMNS, { count: 'estimated' })
    .eq('status', 'active')
    .gt('expires_at', new Date().toISOString())
    .or(`posted_at.is.null,posted_at.gte.${new Date(Date.now() - MAX_AGE_DAYS * 86_400_000).toISOString()}`)
  if (f.kind) q = q.eq('kind', f.kind)
  if (f.min) q = q.gte('rent', f.min)
  if (f.max) q = q.lte('rent', f.max)
  if (f.area) q = q.eq('area_slug', f.area)
  if (f.gender) q = q.or(`gender.is.null,gender.eq.any,gender.eq.${f.gender}`)
  if (f.furnishing) q = q.eq('furnishing', f.furnishing)
  if (f.ownerOnly) q = q.in('poster_kind', ['owner', 'tenant'])
  if (f.source) q = q.eq('source', f.source)
  if (f.days) q = q.gte('posted_at', new Date(Date.now() - f.days * 86_400_000).toISOString())
  for (const k of f.near) q = q.lte(`${k}_m`, NEAR[k])
  if (f.has.length) q = q.filter('details->has', 'cs', JSON.stringify(f.has))
  const { data, count, error } = await (f.sort === 'cheap' ? q.order('rent', { ascending: true }) : q.order('posted_at', { ascending: false, nullsFirst: false }))
    .range(0, (page + 1) * PAGE - 1)
  if (error) throw error
  return { rows: (data ?? []) as Listing[], total: count ?? data?.length ?? 0 }
}

const POINT_COLUMNS = 'id,kind,rent,lat,lng,area_slug,title,source,source_url,posted_at,locality,metro_m,rail_m,hospital_m,poster_kind,size_sqft,furnishing,loc_approx'
/** Supabase sends at most this many rows per request, whatever limit is asked for. */
const SUPABASE_PAGE = 1000
const MAX_POINTS = 15_000

/**
 * Every matching listing, with the few columns the map, the ranking and the CSV need.
 * Fetched in pages of 1,000 at once, since one request never returns more than that.
 * Listings without a pin are included (they still rank); the map skips them.
 */
export async function mapPoints(f: Filters): Promise<Listing[]> {
  if (!supabase) return (await loadSample()).filter((l) => matches(l, f))
  const db = supabase
  const query = (count: boolean) => {
    let q = db
      .from('listings')
      .select(POINT_COLUMNS, count ? { count: 'exact' } : undefined)
      .eq('status', 'active')
      .gt('expires_at', new Date().toISOString())
      .or(`posted_at.is.null,posted_at.gte.${new Date(Date.now() - MAX_AGE_DAYS * 86_400_000).toISOString()}`)
    if (f.kind) q = q.eq('kind', f.kind)
    if (f.min) q = q.gte('rent', f.min)
    if (f.max) q = q.lte('rent', f.max)
    if (f.area) q = q.eq('area_slug', f.area)
    if (f.gender) q = q.or(`gender.is.null,gender.eq.any,gender.eq.${f.gender}`)
    if (f.furnishing) q = q.eq('furnishing', f.furnishing)
    if (f.ownerOnly) q = q.in('poster_kind', ['owner', 'tenant'])
    if (f.source) q = q.eq('source', f.source)
    if (f.days) q = q.gte('posted_at', new Date(Date.now() - f.days * 86_400_000).toISOString())
    for (const k of f.near) q = q.lte(`${k}_m`, NEAR[k])
    if (f.has.length) q = q.filter('details->has', 'cs', JSON.stringify(f.has))
    // A fixed order, so the pages don't overlap or skip rows.
    return q.order('id')
  }
  const first = await query(true).range(0, SUPABASE_PAGE - 1)
  if (first.error) throw first.error
  const rows = (first.data ?? []) as Listing[]
  const total = Math.min(first.count ?? rows.length, MAX_POINTS)
  const rest = []
  for (let from = SUPABASE_PAGE; from < total; from += SUPABASE_PAGE) rest.push(query(false).range(from, Math.min(from + SUPABASE_PAGE, total) - 1))
  for (const r of await Promise.all(rest)) {
    if (r.error) throw r.error
    rows.push(...((r.data ?? []) as Listing[]))
  }
  return rows
}

export async function getListing(id: string): Promise<Listing | null> {
  if (!supabase) return (await loadSample()).find((l) => l.id === id) ?? null
  const { data, error } = await supabase.from('listings').select(COLUMNS).eq('id', id).maybeSingle()
  if (error) throw error
  return data as Listing | null
}

/** Other current listings in the same building (society), for the card's "This building" table. */
export async function buildingListings(society: string): Promise<Listing[]> {
  const name = society.trim().toLowerCase()
  if (!name) return []
  const cutoff = Date.now() - MAX_AGE_DAYS * 86_400_000
  if (!supabase) return (await loadSample()).filter((l) => l.details?.society?.trim().toLowerCase() === name && (!l.posted_at || new Date(l.posted_at).getTime() >= cutoff))
  const { data, error } = await supabase
    .from('listings')
    .select('id,kind,rent,size_sqft,posted_at')
    .eq('status', 'active')
    .gt('expires_at', new Date().toISOString())
    .ilike('details->>society', society.trim())
    .limit(200)
  if (error) throw error
  return (data ?? []) as Listing[]
}

export interface RentStat {
  area_slug: string
  kind: Kind
  listings: number
  p25: number
  median: number
  p75: number
}

function quantile(sorted: number[], q: number) {
  return sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)))]
}

let statsMap: Promise<Map<string, RentStat>> | null = null
/** Rent stats keyed by "area|kind", loaded once. An empty map if they fail (scores then skip value). */
export function rentStatsMap(): Promise<Map<string, RentStat>> {
  statsMap ??= rentStats()
    .then((all) => new Map(all.map((s) => [`${s.area_slug}|${s.kind}`, s])))
    .catch(() => {
      statsMap = null
      return new Map<string, RentStat>()
    })
  return statsMap
}

export async function rentStats(): Promise<RentStat[]> {
  if (supabase) {
    const { data, error } = await supabase.rpc('area_rent_stats')
    if (error) throw error
    return data as RentStat[]
  }
  const groups = new Map<string, number[]>()
  for (const l of await loadSample()) {
    if (!l.area_slug) continue
    const k = `${l.area_slug}|${l.kind}`
    groups.set(k, [...(groups.get(k) ?? []), l.rent])
  }
  return [...groups].map(([k, v]) => {
    const [area_slug, kind] = k.split('|')
    const s = v.sort((a, b) => a - b)
    return { area_slug, kind: kind as Kind, listings: s.length, p25: quantile(s, 0.25), median: quantile(s, 0.5), p75: quantile(s, 0.75) }
  })
}

// ------------------------------------------------------------------ collector health and rent trends

export async function sourceHealth() {
  if (!supabase) return []
  const { data } = await supabase
    .from('source_runs')
    .select('source,started_at,ok,fetched,error')
    .order('started_at', { ascending: false })
    .limit(12)
  return data ?? []
}

export interface RentPoint {
  day: string
  kind: Kind
  median: number
  listings: number
}

export async function rentHistory(slug: string): Promise<RentPoint[]> {
  if (!supabase) return []
  const since = new Date(Date.now() - 180 * 86_400_000).toISOString().slice(0, 10)
  const { data, error } = await supabase
    .from('rent_history')
    .select('day,kind,median,listings')
    .eq('area_slug', slug)
    .gte('day', since)
    .order('day')
  if (error) throw error
  return data as RentPoint[]
}
