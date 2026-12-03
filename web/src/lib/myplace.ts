/**
 * "My place": the person's office or college, kept on their phone only (never sent to us).
 * Used for distance from each listing, directions, and sorting closest first.
 */
import { useSyncExternalStore } from 'react'
import { AREAS } from './areas'
import { LABEL, loadPlaces, loadSearchPlaces, metres } from './places'

export interface MyPlace {
  label: string
  lat: number
  lng: number
}

/** Kolkata's box: south, west, north, east. Keep in step with BBOX in scripts/fetch_places.py. */
export const BBOX = { south: 22.3, west: 88.1, north: 22.98, east: 88.65 }

export function inCity(lat: number, lng: number): boolean {
  return lat >= BBOX.south && lat <= BBOX.north && lng >= BBOX.west && lng <= BBOX.east
}

const KEY = 'krf-my-place'
const listeners = new Set<() => void>()
let cached: MyPlace | null | undefined

function read(): MyPlace | null {
  if (cached !== undefined) return cached
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    cached = v && typeof v.lat === 'number' && typeof v.lng === 'number' && typeof v.label === 'string' ? v : null
  } catch {
    cached = null
  }
  return cached!
}

export function setMyPlace(p: MyPlace | null) {
  cached = p
  try {
    if (p) localStorage.setItem(KEY, JSON.stringify(p))
    else localStorage.removeItem(KEY)
  } catch {
    /* private mode: kept for this visit only */
  }
  listeners.forEach((cb) => cb())
}

export function useMyPlace(): MyPlace | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    read,
  )
}

export function fromMyPlace(p: MyPlace, lat: number | null, lng: number | null): number | null {
  return lat == null || lng == null ? null : metres(p.lat, p.lng, lat, lng)
}

/** "6.2 km" (straight line, rounded). */
export function km(m: number): string {
  const r = Math.max(100, Math.round(m / 100) * 100)
  return r < 1000 ? `${r} m` : `${(m / 1000).toFixed(1)} km`
}

export function directionsUrl(from: MyPlace, lat: number, lng: number): string {
  const q = new URLSearchParams({ api: '1', origin: `${lat},${lng}`, destination: `${from.lat},${from.lng}`, travelmode: 'transit' })
  return `https://www.google.com/maps/dir/?${q}`
}

const NUM = String.raw`-?\d{1,3}(?:\.\d+)?`
const PAIR = new RegExp(String.raw`^\s*(${NUM})\s*°?\s*([NS])?\s*[,;\s]\s*(${NUM})\s*°?\s*([EW])?\s*$`, 'i')
const sane = (lat: number, lng: number) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180

function pair(text: string): { lat: number; lng: number } | null {
  const m = PAIR.exec(text)
  if (!m) return null
  const lat = Number(m[1]) * (m[2]?.toUpperCase() === 'S' ? -1 : 1)
  const lng = Number(m[3]) * (m[4]?.toUpperCase() === 'W' ? -1 : 1)
  return sane(lat, lng) ? { lat, lng } : null
}

/** Short Google links can't be opened from the browser; the caller tells the person what to do. */
export function isShortMapLink(text: string): boolean {
  return /^(https?:\/\/)?(maps\.app\.goo\.gl|goo\.gl\/maps)(\/|$)/i.test(text.trim())
}

/** Ask our route service where a short Google Maps link leads; null if it can't say. */
export async function expandShortLink(link: string): Promise<string | null> {
  try {
    const r = await fetch(`/api/expand?${new URLSearchParams({ u: /^https?:/i.test(link) ? link : `https://${link}` })}`)
    if (!r.ok) return null
    const d = (await r.json()) as { url?: string }
    return typeof d.url === 'string' ? d.url : null
  } catch {
    return null
  }
}

/**
 * Read a point from what someone pastes: "22.5726, 88.3639", or a Google Maps, OpenStreetMap or
 * Apple Maps link. Returns null when no point can be found. Does not check the city (see inCity).
 */
export function parseLocation(input: string): { lat: number; lng: number } | null {
  const text = input.trim()
  if (!text) return null
  const plain = pair(text)
  if (plain) return plain
  if (!/[/?#]/.test(text) || /\s/.test(text)) return null

  // The place itself, not the part of the map on screen.
  const pin = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(text)
  if (pin && sane(Number(pin[1]), Number(pin[2]))) return { lat: Number(pin[1]), lng: Number(pin[2]) }

  let url: URL | null = null
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    url = null
  }
  if (url) {
    const mlat = Number(url.searchParams.get('mlat'))
    const mlon = Number(url.searchParams.get('mlon'))
    if (url.searchParams.has('mlat') && url.searchParams.has('mlon') && sane(mlat, mlon)) return { lat: mlat, lng: mlon }
    for (const key of ['q', 'query', 'll', 'destination', 'daddr']) {
      const v = url.searchParams.get(key)
      const hit = v && pair(v.replace(/^loc:/i, ''))
      if (hit) return hit
    }
  }
  const view = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(text)
  if (view && sane(Number(view[1]), Number(view[2]))) return { lat: Number(view[1]), lng: Number(view[2]) }
  const osm = /#map=\d+(?:\.\d+)?\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/.exec(text)
  if (osm && sane(Number(osm[1]), Number(osm[2]))) return { lat: Number(osm[1]), lng: Number(osm[2]) }
  return null
}

/** The "pick on the map" mode: the picker turns it on, the map shows a crosshair. */
let picking = false
const pickListeners = new Set<() => void>()
export function setPicking(v: boolean) {
  picking = v
  pickListeners.forEach((cb) => cb())
}
export function usePicking(): boolean {
  return useSyncExternalStore(
    (cb) => {
      pickListeners.add(cb)
      return () => pickListeners.delete(cb)
    },
    () => picking,
  )
}

export interface PlaceHit extends MyPlace {
  kind: string
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Search our own areas and named places (stations, colleges, hospitals, markets). */
export async function searchLocal(query: string): Promise<PlaceHit[]> {
  const q = norm(query)
  if (q.length < 2) return []
  const hits: (PlaceHit & { score: number })[] = []
  const score = (name: string) => {
    const n = norm(name)
    if (n === q) return 0
    if (n.startsWith(q)) return 1
    if (n.includes(` ${q}`)) return 2
    if (n.includes(q)) return 3
    return -1
  }
  for (const a of AREAS) {
    const s = Math.min(...[a.name, ...a.aliases].map(score).map((x) => (x < 0 ? 9 : x)))
    if (s < 9) hits.push({ label: a.name, lat: a.lat, lng: a.lng, kind: 'Area', score: s + 0.5 })
  }
  const idx = await loadPlaces()
  const wanted = new Set(['metro', 'rail', 'college', 'hospital', 'market', 'school', 'park'])
  idx.grid.forEach((list) =>
    list.forEach((p) => {
      if (!p.name || !wanted.has(p.cat)) return
      const s = score(p.name)
      if (s >= 0) hits.push({ label: p.name, lat: p.lat, lng: p.lng, kind: LABEL[p.cat], score: s })
    }),
  )
  // Offices, tech parks and malls: only in this file, so it loads here and not with the app.
  const more = await loadSearchPlaces().catch(() => [])
  for (const p of more) {
    const s = score(p.name)
    if (s >= 0) hits.push({ label: p.name, lat: p.lat, lng: p.lng, kind: p.kind, score: s })
  }
  hits.sort((a, b) => a.score - b.score || a.label.length - b.label.length)
  const seen = new Set<string>()
  return hits
    .filter((h) => {
      const k = `${h.kind}|${h.label}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    .slice(0, 8)
    .map(({ score: _s, ...h }) => h)
}

/** OpenStreetMap's address search, for offices and streets we don't list. One request per search. */
export async function searchWider(query: string): Promise<PlaceHit[]> {
  const q = new URLSearchParams({
    format: 'jsonv2',
    q: query,
    countrycodes: 'in',
    viewbox: `${BBOX.west},${BBOX.north},${BBOX.east},${BBOX.south}`,
    bounded: '1',
    limit: '6',
  })
  const r = await fetch(`https://nominatim.openstreetmap.org/search?${q}`, { headers: { Accept: 'application/json' } })
  if (!r.ok) throw new Error('Search is busy. Try again in a minute.')
  const rows = (await r.json()) as { display_name: string; lat: string; lon: string; type: string }[]
  return rows.map((x) => ({
    label: x.display_name.split(',').slice(0, 3).join(',').trim(),
    lat: Number(x.lat),
    lng: Number(x.lon),
    kind: 'Address',
  }))
}
