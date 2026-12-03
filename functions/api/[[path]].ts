/**
 * Routing proxy, a Cloudflare Pages Function (free). Keeps the OpenRouteService key off the phone.
 *
 *   POST /api/matrix  {profile, from:[lat,lng], to:[[lat,lng],...]}  -> {minutes:[...], metres:[...]}
 *   GET  /api/route?profile=&from=lat,lng&to=lat,lng                 -> {minutes, metres}
 *   GET  /api/expand?u=<maps.app.goo.gl link>                        -> {url}
 *
 * Secret: ORS_API_KEY (Pages project settings). Nothing is logged or stored except cached answers
 * for rounded points, which hold no personal data. 503 {busy:true} when the free quota is used up.
 */

interface Env {
  ORS_API_KEY?: string
}
type Point = [number, number] // lat, lng

export const PROFILES = ['driving-car', 'cycling-regular', 'foot-walking'] as const
// api.openrouteservice.org was retired on 2026-04-28 (HTTP 410); the service now lives under api.heigit.org.
const ORS_BASE = 'https://api.heigit.org/openrouteservice'
const MAX_TO = 100
const CACHE_SECONDS = 30 * 24 * 3600
// South, west, north, east of every city we serve. Keep Kolkata in step with web/src/lib/myplace.ts.
export const BOXES: [number, number, number, number][] = [[22.3, 88.1, 22.98, 88.65]]
const EXPAND_HOSTS = new Set(['maps.app.goo.gl', 'goo.gl'])

export function validPoint(p: unknown): p is Point {
  return Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n))
}

export function inBoxes(p: Point): boolean {
  return BOXES.some(([s, w, n, e]) => p[0] >= s && p[0] <= n && p[1] >= w && p[1] <= e)
}

/** About 100 m: enough for a trip time, and it makes the cache key shared and anonymous. */
export function roundPoint(p: Point): Point {
  return [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]
}

export function allowedExpand(raw: string): URL | null {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || !EXPAND_HOSTS.has(u.hostname)) return null
  if (u.hostname === 'goo.gl' && !u.pathname.startsWith('/maps')) return null
  return u
}

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...extra } })

const cacheStore = () => (caches as unknown as { default: Cache }).default

async function cached(key: string, make: () => Promise<Response>): Promise<Response> {
  const req = new Request(`https://cache.invalid/${key}`)
  const hit = await cacheStore().match(req)
  if (hit) return hit
  const res = await make()
  if (res.ok) {
    const store = new Response(res.clone().body, { status: 200, headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${CACHE_SECONDS}` } })
    await cacheStore().put(req, store)
  }
  return res
}

async function ors(env: Env, path: string, init?: RequestInit): Promise<Response | { busy: true } | { error: true }> {
  if (!env.ORS_API_KEY) return { error: true }
  const r = await fetch(`${ORS_BASE}${path}`, {
    ...init,
    headers: { Authorization: env.ORS_API_KEY, 'content-type': 'application/json', accept: 'application/json, application/geo+json', ...(init?.headers ?? {}) },
  })
  if (r.status === 429 || r.status === 403) return { busy: true }
  if (!r.ok) return { error: true }
  return r
}

const fail = (r: { busy: true } | { error: true }) => ('busy' in r ? json({ busy: true }, 503) : json({ error: 'Routing is unavailable.' }, 502))

async function matrix(request: Request, env: Env): Promise<Response> {
  let body: { profile?: string; from?: unknown; to?: unknown }
  try {
    body = await request.json()
  } catch {
    return json({ error: 'Bad request.' }, 400)
  }
  const profile = String(body.profile)
  if (!(PROFILES as readonly string[]).includes(profile)) return json({ error: 'Unknown profile.' }, 400)
  if (!validPoint(body.from) || !Array.isArray(body.to) || body.to.length < 1 || body.to.length > MAX_TO || !body.to.every(validPoint)) {
    return json({ error: 'Bad points.' }, 400)
  }
  const from = roundPoint(body.from)
  const to = (body.to as Point[]).map((p) => [Math.round(p[0] * 10000) / 10000, Math.round(p[1] * 10000) / 10000] as Point)
  if (!inBoxes(from) || !to.every(inBoxes)) return json({ error: 'Outside the cities we cover.' }, 400)

  // Key: profile, rounded origin, and a fingerprint of the destination list.
  const fingerprint = to.map((p) => p.join(',')).join(';')
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(fingerprint))), (b) => b.toString(16).padStart(2, '0')).join('')
  let busy: Response | null = null
  const res = await cached(`matrix/${profile}/${from.join(',')}/${digest}`, async () => {
    const r = await ors(env, `/v2/matrix/${profile}`, {
      method: 'POST',
      body: JSON.stringify({
        locations: [[from[1], from[0]], ...to.map((p) => [p[1], p[0]])],
        sources: [0],
        destinations: to.map((_, i) => i + 1),
        metrics: ['duration', 'distance'],
      }),
    })
    if (!(r instanceof Response)) return (busy = fail(r))
    const d = (await r.json()) as { durations?: (number | null)[][]; distances?: (number | null)[][] }
    const secs = d.durations?.[0] ?? []
    const m = d.distances?.[0] ?? []
    return json({ minutes: secs.map((s) => (s == null ? null : Math.round(s / 60))), metres: m.map((x) => (x == null ? null : Math.round(x))) })
  })
  return busy ?? res
}

async function route(url: URL, env: Env): Promise<Response> {
  const profile = url.searchParams.get('profile') ?? ''
  const point = (k: string): Point | null => {
    const [a, b] = (url.searchParams.get(k) ?? '').split(',').map(Number)
    const p: unknown = [a, b]
    return validPoint(p) ? p : null
  }
  const from = point('from')
  const to = point('to')
  if (!(PROFILES as readonly string[]).includes(profile) || !from || !to) return json({ error: 'Bad request.' }, 400)
  if (!inBoxes(from) || !inBoxes(to)) return json({ error: 'Outside the cities we cover.' }, 400)
  const a = roundPoint(from)
  const b = to.map((n) => Math.round(n * 10000) / 10000) as Point
  let busy: Response | null = null
  const res = await cached(`route/${profile}/${a.join(',')}/${b.join(',')}`, async () => {
    const r = await ors(env, `/v2/directions/${profile}?start=${a[1]},${a[0]}&end=${b[1]},${b[0]}`)
    if (!(r instanceof Response)) return (busy = fail(r))
    const d = (await r.json()) as { features?: { properties?: { summary?: { distance?: number; duration?: number } } }[] }
    const s = d.features?.[0]?.properties?.summary
    if (!s || s.duration == null || s.distance == null) return json({ error: 'No route.' }, 404)
    return json({ minutes: Math.round(s.duration / 60), metres: Math.round(s.distance) })
  })
  return busy ?? res
}

/** Follow a short Google Maps link by hand (at most 5 hops) and hand back only where it ends up. */
async function expand(url: URL): Promise<Response> {
  let u = allowedExpand(url.searchParams.get('u') ?? '')
  if (!u) return json({ error: 'Only Google Maps short links.' }, 400)
  for (let hop = 0; hop < 5; hop++) {
    const r = await fetch(u.toString(), { redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0 (compatible; RentFinderBot)' } })
    const next = r.headers.get('location')
    if (r.status < 300 || r.status >= 400 || !next) return json({ error: 'Could not open that link.' }, 422)
    const target = new URL(next, u)
    if (!EXPAND_HOSTS.has(target.hostname)) return json({ url: target.toString() }, 200, { 'cache-control': 'public, max-age=86400' })
    u = target
  }
  return json({ error: 'Too many redirects.' }, 422)
}

export const onRequest = async (ctx: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = ctx
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/+$/, '')
  try {
    if (path === '/api/matrix' && request.method === 'POST') return await matrix(request, env)
    if (path === '/api/route' && request.method === 'GET') return await route(url, env)
    if (path === '/api/expand' && request.method === 'GET') return await expand(url)
  } catch {
    return json({ error: 'Something went wrong.' }, 500)
  }
  return json({ error: 'Not found.' }, 404)
}
