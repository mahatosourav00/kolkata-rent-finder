/**
 * "My place": the person's office or college, kept on their phone only (never sent to us).
 * Used for distance from each listing, directions, and sorting closest first.
 */
import { useSyncExternalStore } from 'react'
import { AREAS } from './areas'
import { LABEL, loadPlaces, metres } from './places'

export interface MyPlace {
  label: string
  lat: number
  lng: number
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
    viewbox: '88.10,22.98,88.65,22.30',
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
