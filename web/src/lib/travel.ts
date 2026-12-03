/**
 * Trip times from "my place". One matrix call per mode gives every area a time; a listing's own
 * time is that area time scaled by how much nearer or farther the listing is. When the routing
 * proxy is busy or offline we fall back to a rough estimate from the straight line.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { AREAS } from './areas'
import { metres } from './places'
import { useMyPlace, type MyPlace } from './myplace'
import type { Listing } from './types'

export type Mode = 'drive' | 'bike' | 'walk'
export const MODES: { id: Mode; label: string; verb: string; profile: string }[] = [
  { id: 'drive', label: 'Drive', verb: 'drive', profile: 'driving-car' },
  { id: 'bike', label: 'Bike', verb: 'ride', profile: 'cycling-regular' },
  { id: 'walk', label: 'Walk', verb: 'walk', profile: 'foot-walking' },
]
const MODE = Object.fromEntries(MODES.map((m) => [m.id, m])) as Record<Mode, (typeof MODES)[number]>

/** Fallback: city average speeds (km/h) over a straight line stretched by a typical street detour. */
export const SPEED_KMH: Record<Mode, number> = { drive: 22, bike: 14, walk: 4.5 }
export const DETOUR = 1.35
/** A listing's time is its area's time scaled by distance, but never by more than this much either way. */
export const SCALE_RANGE = [0.7, 1.4] as const

export interface Trip {
  minutes: number
  /** "about": from the routing service, scaled. "rough estimate": straight line at city speeds. "exact": routed for this pin. */
  quality: 'exact' | 'about' | 'rough estimate'
}

export function estimateMinutes(straightMetres: number, mode: Mode): number {
  return ((straightMetres * DETOUR) / 1000 / SPEED_KMH[mode]) * 60
}

export function scaleAreaMinutes(areaMinutes: number, listingMetres: number, areaMetres: number): number {
  // Next to the area's middle the ratio is meaningless: keep the area's time.
  if (areaMetres < 300) return areaMinutes
  const r = Math.min(SCALE_RANGE[1], Math.max(SCALE_RANGE[0], listingMetres / areaMetres))
  return areaMinutes * r
}

/** "25 min", "1 h 10 min". Past 20 minutes it rounds to 5, so it never sounds more exact than it is. */
export function formatMinutes(min: number): string {
  const m = min < 20 ? Math.max(1, Math.round(min)) : Math.round(min / 5) * 5
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`
}

export function tripText(t: Trip, mode: Mode): string {
  return `${t.quality === 'exact' ? '' : '≈ '}${formatMinutes(t.minutes)} ${MODE[mode].verb}`
}

// ---------------------------------------------------------------- the chosen mode, kept on the phone

const MODE_KEY = 'krf-travel-mode'
const modeListeners = new Set<() => void>()
let mode: Mode | undefined

function readMode(): Mode {
  if (mode) return mode
  try {
    const v = localStorage.getItem(MODE_KEY)
    mode = v === 'bike' || v === 'walk' ? v : 'drive'
  } catch {
    mode = 'drive'
  }
  return mode
}

export function setTravelMode(m: Mode) {
  mode = m
  try {
    localStorage.setItem(MODE_KEY, m)
  } catch {
    /* private mode: kept for this visit */
  }
  modeListeners.forEach((cb) => cb())
}

export function useTravelMode(): Mode {
  return useSyncExternalStore(
    (cb) => {
      modeListeners.add(cb)
      return () => modeListeners.delete(cb)
    },
    readMode,
  )
}

// ---------------------------------------------------------------- calls to the routing proxy

interface Cell {
  minutes: number
  metres: number
}
export type AreaTimes = Map<string, Cell>

const r3 = (n: number) => Math.round(n * 1000) / 1000
const pending = new Map<string, Promise<AreaTimes | null>>()
const CACHE_PREFIX = 'krf-trips:'
const CACHE_DAYS = 30

function readCache(key: string): AreaTimes | null {
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_PREFIX + key) ?? 'null') as { at: number; rows: [string, number, number][] } | null
    if (!raw || Date.now() - raw.at > CACHE_DAYS * 864e5) return null
    return new Map(raw.rows.map(([slug, minutes, m]) => [slug, { minutes, metres: m }]))
  } catch {
    return null
  }
}

function writeCache(key: string, times: AreaTimes) {
  try {
    // Keep only a few places: this is a speed-up, not a history.
    const old = Object.keys(localStorage).filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_PREFIX + key)
    old.slice(0, Math.max(0, old.length - 5)).forEach((k) => localStorage.removeItem(k))
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ at: Date.now(), rows: [...times].map(([s, c]) => [s, c.minutes, c.metres]) }))
  } catch {
    /* storage full or blocked */
  }
}

async function post(profile: string, from: [number, number], to: [number, number][]): Promise<{ minutes: (number | null)[]; metres: (number | null)[] } | null> {
  try {
    const r = await fetch('/api/matrix', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ profile, from, to }) })
    if (!r.ok) return null
    return await r.json()
  } catch {
    return null
  }
}

/** Time from my place to the middle of every area, for one mode. null when the proxy can't answer. */
export function loadAreaTimes(origin: MyPlace, m: Mode): Promise<AreaTimes | null> {
  const key = `${MODE[m].profile}|${r3(origin.lat)},${r3(origin.lng)}`
  const hit = readCache(key)
  if (hit) return Promise.resolve(hit)
  let p = pending.get(key)
  if (!p) {
    p = post(MODE[m].profile, [r3(origin.lat), r3(origin.lng)], AREAS.map((a) => [a.lat, a.lng])).then((d) => {
      pending.delete(key)
      if (!d) return null
      const out: AreaTimes = new Map()
      AREAS.forEach((a, i) => {
        const minutes = d.minutes[i]
        const dist = d.metres[i]
        if (minutes != null && dist != null) out.set(a.slug, { minutes, metres: dist })
      })
      if (out.size === 0) return null
      writeCache(key, out)
      return out
    })
    pending.set(key, p)
  }
  return p
}

const routeCache = new Map<string, Promise<Cell | null>>()

/** The routed time for one pin (opened listing only). */
export function loadRoute(origin: MyPlace, lat: number, lng: number, m: Mode): Promise<Cell | null> {
  const q = new URLSearchParams({ profile: MODE[m].profile, from: `${r3(origin.lat)},${r3(origin.lng)}`, to: `${lat.toFixed(4)},${lng.toFixed(4)}` })
  const key = q.toString()
  let p = routeCache.get(key)
  if (!p) {
    p = fetch(`/api/route?${key}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => (d && typeof d.minutes === 'number' && typeof d.metres === 'number' ? { minutes: d.minutes, metres: d.metres } : null))
      .catch(() => null)
    routeCache.set(key, p)
  }
  return p
}

const hubCache = new Map<string, Promise<Record<string, number> | null>>()

/** Car minutes from a point (an area's middle) to each hub, by hub id. null when the proxy can't answer. */
export function loadHubTimes(lat: number, lng: number, hubs: { id: string; lat: number; lng: number }[]): Promise<Record<string, number> | null> {
  const key = `${r3(lat)},${r3(lng)}`
  let p = hubCache.get(key)
  if (!p) {
    p = post(MODE.drive.profile, [r3(lat), r3(lng)], hubs.map((h) => [h.lat, h.lng])).then((d) => {
      if (!d) return null
      const out: Record<string, number> = {}
      hubs.forEach((h, i) => {
        const m = d.minutes[i]
        if (m != null) out[h.id] = m
      })
      return Object.keys(out).length ? out : null
    })
    hubCache.set(key, p)
  }
  return p
}

// ---------------------------------------------------------------- what the screens use

const AREA = new Map(AREAS.map((a) => [a.slug, a]))

/** A listing's trip: its area's routed time scaled by distance, else a rough estimate. null without a pin. */
export function tripFor(l: Pick<Listing, 'lat' | 'lng' | 'area_slug'>, origin: MyPlace, m: Mode, times: AreaTimes | null): Trip | null {
  if (l.lat == null || l.lng == null) return null
  const straight = metres(origin.lat, origin.lng, l.lat, l.lng)
  const area = l.area_slug ? AREA.get(l.area_slug) : undefined
  const cell = l.area_slug ? times?.get(l.area_slug) : undefined
  if (area && cell) {
    const areaStraight = metres(origin.lat, origin.lng, area.lat, area.lng)
    return { minutes: scaleAreaMinutes(cell.minutes, straight, areaStraight), quality: 'about' }
  }
  return { minutes: estimateMinutes(straight, m), quality: 'rough estimate' }
}

export interface Trips {
  mode: Mode
  origin: MyPlace | null
  /** Routed area times are in (false while loading, or when the proxy is down: estimates are shown). */
  routed: boolean
  of: (l: Pick<Listing, 'lat' | 'lng' | 'area_slug'>) => Trip | null
}

/** Trip times from my place in the chosen mode. Safe to call from several components: calls are shared. */
export function useTrips(): Trips {
  const origin = useMyPlace()
  const mode = useTravelMode()
  const [times, setTimes] = useState<AreaTimes | null>(null)
  const lat = origin?.lat
  const lng = origin?.lng
  useEffect(() => {
    setTimes(null)
    if (lat == null || lng == null) return
    let live = true
    loadAreaTimes({ label: '', lat, lng }, mode).then((t) => live && setTimes(t))
    return () => {
      live = false
    }
  }, [lat, lng, mode])
  return useMemo(
    () => ({ mode, origin, routed: times != null, of: (l) => (origin ? tripFor(l, origin, mode, times) : null) }),
    [mode, origin, times],
  )
}
