import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { matches, MAX_AGE_DAYS, NEAR, type Filters } from './filters'
import { metres } from './places'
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
    const all = (await loadSample()).filter((l) => matches(l, f))
    if (near) all.sort((a, b) => far(origin, a) - far(origin, b))
    else if (f.sort === 'cheap') all.sort((a, b) => a.rent - b.rent)
    else all.sort((a, b) => (b.posted_at ?? '').localeCompare(a.posted_at ?? ''))
    return { rows: all.slice(0, (page + 1) * PAGE), total: all.length }
  }
  if (near) {
    // Rank every matching pin by distance, then fetch the full rows for this page.
    const pts = (await mapPoints(f)).sort((a, b) => far(origin, a) - far(origin, b))
    const ids = pts.slice(0, (page + 1) * PAGE).map((p) => p.id!)
    if (ids.length === 0) return { rows: [], total: 0 }
    const { data, error } = await supabase.from('listings').select(COLUMNS).in('id', ids)
    if (error) throw error
    const pos = new Map(ids.map((id, i) => [id, i]))
    const rows = ((data ?? []) as Listing[]).sort((a, b) => pos.get(a.id!)! - pos.get(b.id!)!)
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

/** Points for the map: everything matching, coordinates only, capped. */
export async function mapPoints(f: Filters): Promise<Listing[]> {
  if (!supabase) return (await loadSample()).filter((l) => matches(l, f) && l.lat != null)
  let q = supabase
    .from('listings')
    .select('id,kind,rent,lat,lng,area_slug,title,source,source_url,posted_at,locality')
    .eq('status', 'active')
    .gt('expires_at', new Date().toISOString())
    .or(`posted_at.is.null,posted_at.gte.${new Date(Date.now() - MAX_AGE_DAYS * 86_400_000).toISOString()}`)
    .not('lat', 'is', null)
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
  const { data, error } = await q.limit(3000)
  if (error) throw error
  return (data ?? []) as Listing[]
}

export async function getListing(id: string): Promise<Listing | null> {
  if (!supabase) return (await loadSample()).find((l) => l.id === id) ?? null
  const { data, error } = await supabase.from('listings').select(COLUMNS).eq('id', id).maybeSingle()
  if (error) throw error
  return data as Listing | null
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
