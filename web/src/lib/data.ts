import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import { matches, MAX_AGE_DAYS, NEAR, type Filters } from './filters'
import { metres } from './places'
import type { Kind, Listing } from './types'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** Without Supabase keys the app runs read-only on a bundled sample of real listings. */
export const supabase: SupabaseClient | null = url && anon ? createClient(url, anon) : null
export const isLive = Boolean(supabase)

const COLUMNS =
  'id,source,source_id,source_url,kind,rent,rent_max,deposit,area_slug,locality,lat,lng,furnishing,gender,tenant_pref,poster_kind,size_sqft,food_included,title,notes,available_from,posted_at,status,expires_at,created_by,loc_approx,metro_m,rail_m,hospital_m,last_seen_at,details,listing_photos(id,path,width,height,position)'

export const PAGE = 60

let sample: Promise<Listing[]> | null = null
function loadSample(): Promise<Listing[]> {
  sample ??= fetch('/sample-listings.json')
    .then((r) => (r.ok ? r.json() : []))
    .then((rows: Listing[]) => rows.map((r, i) => ({ ...r, id: r.id ?? `sample-${i}` })))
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

// ------------------------------------------------------------------ signed-in features

export async function getSession(): Promise<Session | null> {
  if (!supabase) return null
  return (await supabase.auth.getSession()).data.session
}

export function onAuth(cb: (s: Session | null) => void) {
  if (!supabase) return () => {}
  const { data } = supabase.auth.onAuthStateChange((_e, s) => cb(s))
  return () => data.subscription.unsubscribe()
}

export async function signInWithGoogle(returnTo: string) {
  await supabase!.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + returnTo } })
}

export async function signInWithEmail(email: string, returnTo: string) {
  const { error } = await supabase!.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + returnTo } })
  if (error) throw error
}

export async function signOut() {
  await supabase?.auth.signOut()
}

export type NewPost = Pick<
  Listing,
  'source' | 'source_url' | 'kind' | 'rent' | 'deposit' | 'area_slug' | 'locality' | 'lat' | 'lng' | 'furnishing' | 'gender' | 'tenant_pref' | 'poster_kind' | 'food_included' | 'title' | 'notes' | 'available_from'
>

export async function createPost(post: NewPost, contact: string | null): Promise<string> {
  const { data: u } = await supabase!.auth.getUser()
  const { data, error } = await supabase!
    .from('listings')
    .insert({ ...post, created_by: u.user!.id })
    .select('id')
    .single()
  if (error) throw error
  if (contact) {
    const { error: e2 } = await supabase!.from('listing_contacts').insert({ listing_id: data.id, contact })
    if (e2) throw e2
  }
  return data.id as string
}

export async function myListings(): Promise<Listing[]> {
  const { data: u } = await supabase!.auth.getUser()
  const { data, error } = await supabase!
    .from('listings')
    .select(COLUMNS)
    .eq('created_by', u.user!.id)
    .order('first_seen_at', { ascending: false })
  if (error) throw error
  return data as Listing[]
}

export async function updateListing(id: string, patch: Partial<Listing>) {
  const { error } = await supabase!.from('listings').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteListing(id: string) {
  const { error } = await supabase!.from('listings').delete().eq('id', id)
  if (error) throw error
}

export async function revealContact(id: string): Promise<string | null> {
  const { data, error } = await supabase!.rpc('reveal_contact', { p_listing: id })
  if (error) throw error
  return (data as string) ?? null
}

export async function reportListing(id: string, reason: string) {
  const { error } = await supabase!.from('reports').insert({ listing_id: id, reason })
  if (error && error.code !== '23505') throw error // 23505: already reported by this user
}

export async function isAdmin(): Promise<boolean> {
  if (!supabase) return false
  const { data } = await supabase.rpc('is_admin')
  return Boolean(data)
}

export async function hiddenListings(): Promise<Listing[]> {
  const { data, error } = await supabase!.from('listings').select(COLUMNS).eq('status', 'hidden').limit(200)
  if (error) throw error
  return data as Listing[]
}

export async function sourceHealth() {
  if (!supabase) return []
  const { data } = await supabase
    .from('source_runs')
    .select('source,started_at,ok,fetched,error')
    .order('started_at', { ascending: false })
    .limit(12)
  return data ?? []
}

// ------------------------------------------------------------------ area reviews, visits, trends

export const TOPICS = [
  { id: 'waterlogging', label: 'Waterlogging in monsoon', low: 'Floods every year', high: 'Never floods' },
  { id: 'safety', label: 'Safety at night', low: 'Feels unsafe', high: 'Feels very safe' },
  { id: 'power', label: 'Power supply', low: 'Frequent cuts', high: 'Almost never cut' },
  { id: 'water', label: 'Water supply', low: 'Often short', high: 'Always enough' },
  { id: 'transport', label: 'Getting around', low: 'Hard to get transport', high: 'Easy, plenty of options' },
  { id: 'noise', label: 'Quiet', low: 'Very noisy', high: 'Very quiet' },
  { id: 'network', label: 'Mobile network', low: 'Poor signal', high: 'Strong signal' },
] as const
export type Topic = (typeof TOPICS)[number]['id']

export const RELATIONS = [
  { id: 'live', label: 'I live here' },
  { id: 'lived', label: 'I lived here before' },
  { id: 'work', label: 'I work or study here' },
  { id: 'visit', label: 'I visit often' },
] as const

export interface AreaReview {
  id?: string
  area_slug: string
  relation: (typeof RELATIONS)[number]['id']
  tip: string | null
  created_at?: string
  updated_at?: string
  status?: 'active' | 'hidden'
  report_count?: number
  waterlogging: number | null
  safety: number | null
  power: number | null
  water: number | null
  transport: number | null
  noise: number | null
  network: number | null
}

export interface TopicSummary {
  topic: Topic
  average: number
  ratings: number
}

const REVIEW_COLUMNS = 'id,area_slug,relation,tip,created_at,updated_at,waterlogging,safety,power,water,transport,noise,network'

export async function areaReviews(slug: string): Promise<AreaReview[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('area_reviews')
    .select(REVIEW_COLUMNS)
    .eq('area_slug', slug)
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(60)
  if (error) throw error
  return data as AreaReview[]
}

export async function reviewSummary(slug: string): Promise<TopicSummary[]> {
  if (!supabase) return []
  const { data, error } = await supabase.rpc('area_review_summary', { p_area: slug })
  if (error) throw error
  return ((data ?? []) as TopicSummary[]).map((t) => ({ ...t, average: Number(t.average), ratings: Number(t.ratings) }))
}

export async function myReview(slug: string): Promise<AreaReview | null> {
  const { data: u } = await supabase!.auth.getUser()
  if (!u.user) return null
  const { data, error } = await supabase!
    .from('area_reviews')
    .select(`${REVIEW_COLUMNS},status`)
    .eq('area_slug', slug)
    .eq('user_id', u.user.id)
    .maybeSingle()
  if (error) throw error
  return data as AreaReview | null
}

export async function saveReview(r: AreaReview) {
  const { id: _id, created_at: _c, updated_at: _u, status: _s, report_count: _r, ...row } = r
  const { data: u } = await supabase!.auth.getUser()
  const { error } = await supabase!.from('area_reviews').upsert({ ...row, user_id: u.user!.id }, { onConflict: 'area_slug,user_id' })
  if (error) throw error
}

export async function deleteReview(id: string) {
  const { error } = await supabase!.from('area_reviews').delete().eq('id', id)
  if (error) throw error
}

export async function reportReview(id: string, reason: string) {
  const { error } = await supabase!.from('review_reports').insert({ review_id: id, reason })
  if (error && error.code !== '23505') throw error
}

export async function hiddenReviews(): Promise<(AreaReview & { report_count: number })[]> {
  const { data, error } = await supabase!.from('area_reviews').select(`${REVIEW_COLUMNS},status,report_count`).eq('status', 'hidden').limit(200)
  if (error) throw error
  return data as (AreaReview & { report_count: number })[]
}

export async function setReviewStatus(id: string, status: 'active' | 'hidden') {
  const { error } = await supabase!.from('area_reviews').update({ status }).eq('id', id)
  if (error) throw error
}

export interface VisitSummary {
  visits: number
  matched: number
  broker_answers: number
  broker_honest: number
}

export async function visitSummary(listingId: string): Promise<VisitSummary | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('visit_summary', { p_listing: listingId })
  if (error) throw error
  const r = (data as VisitSummary[] | null)?.[0]
  return r ? { visits: Number(r.visits), matched: Number(r.matched), broker_answers: Number(r.broker_answers), broker_honest: Number(r.broker_honest) } : null
}

export async function giveFeedback(listingId: string, matched: boolean, brokerHonest: boolean | null) {
  const { data: u } = await supabase!.auth.getUser()
  const { error } = await supabase!
    .from('visit_feedback')
    .upsert({ listing_id: listingId, user_id: u.user!.id, matched, broker_honest: brokerHonest }, { onConflict: 'listing_id,user_id' })
  if (error) throw error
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

// ------------------------------------------------------------------ charges people were asked to pay

export interface ChargeSummary {
  reports: number
  brokerage: number | null
  brokerage_n: number
  deposit_months: number | null
  deposit_n: number
  maintenance: number | null
  maintenance_n: number
  electricity_rate: number | null
  electricity_n: number
  lock_in_months: number | null
  lock_in_n: number
}

export async function chargeSummary(listingId: string): Promise<ChargeSummary | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('charge_summary', { p_listing: listingId })
  if (error) throw error
  const r = (data as Record<string, unknown>[] | null)?.[0]
  if (!r || !Number(r.reports)) return null
  const n = (k: string) => (r[k] == null ? null : Number(r[k]))
  return {
    reports: Number(r.reports),
    brokerage: n('brokerage'), brokerage_n: Number(r.brokerage_n),
    deposit_months: n('deposit_months'), deposit_n: Number(r.deposit_n),
    maintenance: n('maintenance'), maintenance_n: Number(r.maintenance_n),
    electricity_rate: n('electricity_rate'), electricity_n: Number(r.electricity_n),
    lock_in_months: n('lock_in_months'), lock_in_n: Number(r.lock_in_n),
  }
}

export interface ChargeReport {
  brokerage: number | null
  deposit_months: number | null
  maintenance: number | null
  electricity_rate: number | null
  lock_in_months: number | null
  other_note: string | null
}

export async function reportCharges(listingId: string, c: ChargeReport) {
  const { data: u } = await supabase!.auth.getUser()
  const { error } = await supabase!.from('charge_reports').upsert({ listing_id: listingId, user_id: u.user!.id, ...c }, { onConflict: 'listing_id,user_id' })
  if (error) throw error
}

export interface AreaCharges {
  reports: number
  electricity_rate: number | null
  electricity_n: number
  brokerage_share: number | null
  brokerage_n: number
}

export async function areaChargeSummary(slug: string): Promise<AreaCharges | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('area_charge_summary', { p_area: slug })
  if (error) throw error
  const r = (data as Record<string, unknown>[] | null)?.[0]
  if (!r || !Number(r.reports)) return null
  return {
    reports: Number(r.reports),
    electricity_rate: r.electricity_rate == null ? null : Number(r.electricity_rate),
    electricity_n: Number(r.electricity_n),
    brokerage_share: r.brokerage_share == null ? null : Number(r.brokerage_share),
    brokerage_n: Number(r.brokerage_n),
  }
}
