/** Places many people travel to daily; area pages show how far each is. */
import commutes from '../../../data/commutes.json'
import { metres } from './places'

export interface Hub {
  id: string
  name: string
  lat: number
  lng: number
}

// Coordinates are the metro or railway station (OpenStreetMap), or the airport terminal.
export const HUBS: Hub[] = [
  { id: 'sector-v', name: 'Salt Lake Sector V', lat: 22.58094, lng: 88.42909 },
  { id: 'park-street', name: 'Park Street', lat: 22.55516, lng: 88.35012 },
  { id: 'esplanade', name: 'Esplanade', lat: 22.56361, lng: 88.35121 },
  { id: 'howrah', name: 'Howrah Station', lat: 22.58287, lng: 88.34281 },
  { id: 'sealdah', name: 'Sealdah Station', lat: 22.56797, lng: 88.3711 },
  { id: 'new-town', name: 'New Town', lat: 22.58, lng: 88.47 },
  { id: 'airport', name: 'Airport', lat: 22.652, lng: 88.4463 },
]

/** Car minutes without traffic, from scripts/area_commutes.py (empty until it has been run). */
const DRIVE = commutes as Record<string, Record<string, number>>

export function hubTrips(areaSlug: string, lat: number, lng: number) {
  return HUBS.map((h) => ({
    hub: h,
    metres: metres(lat, lng, h.lat, h.lng),
    driveMin: DRIVE[areaSlug]?.[h.id] ?? null,
    route: `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', origin: `${lat},${lng}`, destination: `${h.lat},${h.lng}`, travelmode: 'transit' })}`,
  })).sort((a, b) => a.metres - b.metres)
}
