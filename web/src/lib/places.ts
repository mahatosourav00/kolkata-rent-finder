/**
 * Useful places near a listing, from data/places.json (OpenStreetMap, refreshed weekly).
 * The file is about 180 KB, so it loads on first use, not with the app.
 */

export type PlaceCat =
  | 'metro' | 'rail' | 'bus' | 'ferry'
  | 'market' | 'grocery' | 'atm' | 'pharmacy'
  | 'hospital' | 'clinic' | 'police'
  | 'school' | 'college' | 'park' | 'gym'

export interface Place {
  cat: PlaceCat
  lat: number
  lng: number
  name: string
}

export interface MetroLine {
  name: string
  colour: string
  segments: [number, number][][]
}

interface PlacesDoc {
  updated: string
  categories: { id: PlaceCat; label: string }[]
  places: [number, number, number, string][]
  metro_lines: MetroLine[]
}

export const GROUPS: { id: 'transport' | 'needs' | 'health' | 'leisure'; label: string; cats: PlaceCat[] }[] = [
  { id: 'transport', label: 'Getting around', cats: ['metro', 'rail', 'bus', 'ferry'] },
  { id: 'needs', label: 'Daily needs', cats: ['market', 'grocery', 'atm', 'pharmacy'] },
  { id: 'health', label: 'Health and safety', cats: ['hospital', 'clinic', 'police'] },
  { id: 'leisure', label: 'Study and leisure', cats: ['school', 'college', 'park', 'gym'] },
]
export const GROUP_OF = Object.fromEntries(GROUPS.flatMap((g) => g.cats.map((c) => [c, g.id]))) as Record<PlaceCat, (typeof GROUPS)[number]['id']>

export const LABEL: Record<PlaceCat, string> = {
  metro: 'Metro', rail: 'Railway station', bus: 'Bus stop', ferry: 'Ferry ghat',
  market: 'Market', grocery: 'Grocery', atm: 'ATM or bank', pharmacy: 'Pharmacy',
  hospital: 'Hospital', clinic: 'Clinic', police: 'Police station',
  school: 'School', college: 'College', park: 'Park', gym: 'Gym',
}

const CELL = 0.02 // degrees, about 2 km
const RADIUS = 2000 // metres: beyond this a place isn't "nearby"

interface Index {
  updated: string
  grid: Map<string, Place[]>
  lines: MetroLine[]
}

let loading: Promise<Index> | null = null

export function loadPlaces(): Promise<Index> {
  loading ??= import('../../../data/places.json').then((mod) => {
    const doc = (mod.default ?? mod) as unknown as PlacesDoc
    const grid = new Map<string, Place[]>()
    for (const [ci, lat, lng, name] of doc.places) {
      const cat = doc.categories[ci].id
      const key = `${cat}:${Math.floor(lat / CELL)}:${Math.floor(lng / CELL)}`
      const list = grid.get(key) ?? []
      list.push({ cat, lat, lng, name })
      grid.set(key, list)
    }
    return { updated: doc.updated, grid, lines: doc.metro_lines }
  })
  return loading
}

interface SearchDoc {
  kinds: string[]
  places: [number, number, string, number][]
}

export interface SearchPlace {
  lat: number
  lng: number
  name: string
  kind: string
}

let searchLoading: Promise<SearchPlace[]> | null = null

/** Named offices, campuses, colleges and malls, only for the "my place" search; loads when the picker opens. */
export function loadSearchPlaces(): Promise<SearchPlace[]> {
  searchLoading ??= import('../../../data/search_places.json').then((mod) => {
    const doc = (mod.default ?? mod) as unknown as SearchDoc
    return doc.places.map(([lat, lng, name, k]) => ({ lat, lng, name, kind: doc.kinds[k] }))
  })
  return searchLoading
}

/** Straight-line metres; exact enough within a few km. */
export function metres(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const x = ((lng2 - lng1) * Math.PI) / 180 * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180)
  const y = ((lat2 - lat1) * Math.PI) / 180
  return 6_371_000 * Math.hypot(x, y)
}

export interface Near extends Place {
  m: number
}

export interface Nearby {
  /** Closest place of each kind within 2 km. */
  closest: Partial<Record<PlaceCat, Near>>
  /** How many of each kind within 500 m and 1 km. */
  within500: Partial<Record<PlaceCat, number>>
  within1k: Partial<Record<PlaceCat, number>>
  /** Everything within 1 km, closest first, for the map. */
  around: Near[]
  updated: string
}

export function nearbyFrom(index: Index, lat: number, lng: number): Nearby {
  const gy = Math.floor(lat / CELL)
  const gx = Math.floor(lng / CELL)
  const closest: Nearby['closest'] = {}
  const within500: Nearby['within500'] = {}
  const within1k: Nearby['within1k'] = {}
  const around: Near[] = []
  for (const g of GROUPS)
    for (const cat of g.cats)
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          for (const p of index.grid.get(`${cat}:${gy + dy}:${gx + dx}`) ?? []) {
            const m = metres(lat, lng, p.lat, p.lng)
            if (m > RADIUS) continue
            if (!closest[cat] || m < closest[cat]!.m) closest[cat] = { ...p, m }
            if (m <= 500) within500[cat] = (within500[cat] ?? 0) + 1
            if (m <= 1000) {
              within1k[cat] = (within1k[cat] ?? 0) + 1
              around.push({ ...p, m })
            }
          }
  around.sort((a, b) => a.m - b.m)
  return { closest, within500, within1k, around, updated: index.updated }
}

/** "about 450 m" or "about 1.2 km", rounded so it never sounds more exact than it is. */
export function distance(m: number): string {
  const r = Math.max(50, Math.round(m / 50) * 50)
  if (r < 1000) return `about ${r} m`
  return `about ${(m / 1000).toFixed(1)} km`
}

/** Walking minutes: streets are rarely straight, so add a third, at 80 m a minute. */
export function walk(m: number): string {
  const min = Math.max(1, Math.round((m * 1.3) / 80))
  return min > 25 ? '' : `${min} min walk`
}

/** One factual line about getting around, from real counts only. */
export function connectivity(n: Nearby): string {
  const parts: string[] = []
  const metro = n.closest.metro
  const rail = n.closest.rail
  if (metro && metro.m <= 1000) parts.push(`metro ${distance(metro.m).replace('about ', '')} away`)
  if (rail && rail.m <= 1000) parts.push(`railway station ${distance(rail.m).replace('about ', '')} away`)
  const buses = n.within500.bus ?? 0
  if (buses > 0) parts.push(`${buses} bus stop${buses === 1 ? '' : 's'} within 500 m`)
  if (parts.length === 0) return ''
  const s = parts.join(', ')
  const well = (metro && metro.m <= 800) || (rail && rail.m <= 800) || buses >= 3
  return `${well ? 'Well connected' : 'Connected'}: ${s}.`
}

/** How many places of each kind lie within `radius` metres, and the closest named one. */
export function countWithin(
  index: Index,
  lat: number,
  lng: number,
  radius: number,
): { counts: Partial<Record<PlaceCat, number>>; closest: Partial<Record<PlaceCat, Near>> } {
  const counts: Partial<Record<PlaceCat, number>> = {}
  const closest: Partial<Record<PlaceCat, Near>> = {}
  const reach = Math.ceil(radius / 2000)
  const gy = Math.floor(lat / CELL)
  const gx = Math.floor(lng / CELL)
  for (const g of GROUPS)
    for (const cat of g.cats)
      for (let dy = -reach; dy <= reach; dy++)
        for (let dx = -reach; dx <= reach; dx++)
          for (const p of index.grid.get(`${cat}:${gy + dy}:${gx + dx}`) ?? []) {
            const m = metres(lat, lng, p.lat, p.lng)
            if (m > radius) continue
            counts[cat] = (counts[cat] ?? 0) + 1
            if (p.name && (!closest[cat] || m < closest[cat]!.m)) closest[cat] = { ...p, m }
          }
  return { counts, closest }
}
