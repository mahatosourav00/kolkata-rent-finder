import { useEffect, useState } from 'react'
import { areaName } from '../lib/areas'
import { connectivity, distance, GROUP_OF, GROUPS, LABEL, loadPlaces, nearbyFrom, walk, type Near, type Nearby } from '../lib/places'
import type { Listing } from '../lib/types'

/** Places near a listing's pin; null while the places file loads or when there's no pin. */
export function useNearby(l: Listing | null): Nearby | null {
  const [n, setN] = useState<Nearby | null>(null)
  const lat = l?.lat
  const lng = l?.lng
  useEffect(() => {
    setN(null)
    if (lat == null || lng == null) return
    let live = true
    loadPlaces()
      .then((idx) => live && setN(nearbyFrom(idx, lat, lng)))
      .catch(() => live && setN(null))
    return () => {
      live = false
    }
  }, [lat, lng])
  return n
}

/** A Google Maps search for that kind of place around a pin, for when open maps come up empty. */
function googleSearch(what: string, lat: number, lng: number): string {
  return `https://www.google.com/maps/search/${encodeURIComponent(what.toLowerCase())}/@${lat},${lng},16z`
}

export function NearbySection({ l, nearby, onPlace }: { l: Listing; nearby: Nearby | null; onPlace?: (p: Near) => void }) {
  if (l.lat == null || l.lng == null) return null
  if (!nearby)
    return (
      <section className="nearby" aria-busy="true">
        <h3>What’s nearby</h3>
        <p className="muted small">Finding nearby places…</p>
      </section>
    )
  const line = connectivity(nearby)
  const updated = new Date(nearby.updated).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

  return (
    <section className="nearby" aria-labelledby="nearby-title">
      <h3 id="nearby-title">What’s nearby</h3>
      {line && <p className="nearby__line">{line}</p>}
      {l.loc_approx && (
        <p className="note">
          The exact spot isn’t known, so this listing is pinned near the middle of {areaName(l.area_slug) ?? 'its area'}. Distances are rough.
        </p>
      )}
      {GROUPS.map((g) => (
        <div className="nearby__group" key={g.id}>
          <h4>{g.label}</h4>
          <ul>
            {g.cats.map((cat) => {
              const p = nearby.closest[cat]
              if (!p)
                return (
                  <li key={cat} className="place place--none">
                    <span className="place__cat">{LABEL[cat]}</span>
                    <span className="place__dist">
                      None found on open maps within 2 km.{' '}
                      <a href={googleSearch(LABEL[cat], l.lat!, l.lng!)} target="_blank" rel="noopener noreferrer">
                        Check on Google Maps
                      </a>
                    </span>
                  </li>
                )
              const count = cat === 'bus' ? nearby.within500.bus ?? 0 : 0
              const w = walk(p.m)
              const body = (
                <>
                  <span className="place__dot" data-group={GROUP_OF[cat]} aria-hidden="true" />
                  <span className="place__cat">{LABEL[cat]}</span>
                  <span className="place__name">{p.name || `Unnamed ${LABEL[cat].toLowerCase()}`}</span>
                  <span className="place__dist">
                    {distance(p.m)}
                    {w && `, ${w}`}
                    {count > 1 && `, ${count} within 500 m`}
                  </span>
                </>
              )
              return (
                <li key={cat}>
                  {onPlace ? (
                    <button type="button" className="place" onClick={() => onPlace(p)} aria-label={`Show ${p.name || LABEL[cat]} on the map`}>
                      {body}
                    </button>
                  ) : (
                    <span className="place">{body}</span>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      ))}
      <p className="muted small">
        Straight-line distances to places from OpenStreetMap contributors and Overture Maps Foundation (updated {updated}). Some shops and bus stops may be missing.
      </p>
    </section>
  )
}
