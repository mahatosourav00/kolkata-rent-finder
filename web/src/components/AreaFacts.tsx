import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AREAS, type Area } from '../lib/areas'
import type { RentStat } from '../lib/data'
import { HUBS, hubTrips } from '../lib/hubs'
import { loadHubTimes } from '../lib/travel'
import { km } from '../lib/myplace'
import { countWithin, GROUP_OF, GROUPS, LABEL, loadPlaces, metres, type PlaceCat } from '../lib/places'
import { rupees } from '../lib/types'

const RADIUS = 1500

const PLURAL: Record<PlaceCat, string> = {
  metro: 'metro stations', rail: 'railway stations', bus: 'bus stops', ferry: 'ferry ghats',
  market: 'markets', grocery: 'grocery shops', atm: 'ATMs and banks', pharmacy: 'pharmacies',
  hospital: 'hospitals', clinic: 'clinics', police: 'police stations',
  school: 'schools', college: 'colleges', park: 'parks', gym: 'gyms',
}

/** What's within 1.5 km of the area's middle, from OpenStreetMap. */
export function AreaFacilities({ area }: { area: Area }) {
  const [data, setData] = useState<ReturnType<typeof countWithin> | null>(null)
  useEffect(() => {
    loadPlaces().then((idx) => setData(countWithin(idx, area.lat, area.lng, RADIUS)))
  }, [area])
  if (!data) return <p className="muted">Counting nearby places…</p>
  return (
    <div className="facilities">
      {GROUPS.map((g) => (
        <div key={g.id} className="facilities__group">
          <h3>{g.label}</h3>
          <ul>
            {g.cats.map((c) => {
              const n = data.counts[c] ?? 0
              const near = data.closest[c]
              return (
                <li key={c} className={n ? 'fact' : 'fact fact--none'}>
                  <span className="place__dot" data-group={GROUP_OF[c]} aria-hidden="true" />
                  <span className="fact__n">{n}</span>
                  <span className="fact__what">
                    {n === 1 ? LABEL[c].toLowerCase() : PLURAL[c]}
                    {near && (c === 'metro' || c === 'rail' || c === 'hospital' || c === 'market') && (
                      <span className="fact__near">closest: {near.name}</span>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
      <p className="small muted">
        Within 1.5 km of the middle of the area, as listed on OpenStreetMap and Overture Maps. Smaller shops and bus stops are often missing from the map.
      </p>
    </div>
  )
}

export function AreaTrips({ area }: { area: Area }) {
  const [routed, setRouted] = useState<Record<string, number> | null>(null)
  useEffect(() => {
    setRouted(null)
    let live = true
    loadHubTimes(area.lat, area.lng, HUBS).then((t) => live && setRouted(t))
    return () => {
      live = false
    }
  }, [area.lat, area.lng])
  const trips = hubTrips(area.slug, area.lat, area.lng).map((t) => ({ ...t, driveMin: routed?.[t.hub.id] ?? t.driveMin }))
  const anyDrive = trips.some((t) => t.driveMin != null)
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th scope="col">To</th>
            <th scope="col" className="num">Distance</th>
            {anyDrive && <th scope="col" className="num">By car, no traffic</th>}
            <th scope="col">
              <span className="visually-hidden">Route</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {trips.map((t) => (
            <tr key={t.hub.id}>
              <td>{t.hub.name}</td>
              <td className="num">{t.metres < 700 ? 'Right here' : km(t.metres)}</td>
              {anyDrive && <td className="num">{t.driveMin != null ? `${t.driveMin} min` : '–'}</td>}
              <td>
                {t.metres >= 700 && (
                  <a href={t.route} target="_blank" rel="noopener noreferrer">
                    Bus and metro route
                  </a>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted">Straight-line distance from the middle of {area.name}. The route link opens Google Maps with live bus and metro options.</p>
    </div>
  )
}

export function NearbyAreas({ area, stats }: { area: Area; stats: Map<string, RentStat> | null }) {
  const near = AREAS.filter((a) => a.slug !== area.slug)
    .map((a) => ({ a, m: metres(area.lat, area.lng, a.lat, a.lng) }))
    .sort((x, y) => x.m - y.m)
    .slice(0, 6)
  return (
    <ul className="near-areas">
      {near.map(({ a, m }) => {
        const s = stats?.get(`${a.slug}|1bhk`)
        return (
          <li key={a.slug}>
            <Link to={`/areas/${a.slug}`} className="near-area">
              <span className="near-area__name">{a.name}</span>
              <span className="small muted">{km(m)} away</span>
              <span className="near-area__rent">{s && s.listings >= 3 ? `1 BHK about ${rupees(s.median)}` : 'Few 1 BHK listings'}</span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
