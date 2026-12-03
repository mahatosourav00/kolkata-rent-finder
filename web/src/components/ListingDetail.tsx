import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { daysAgo, kindLabel, rupees, SOURCE_LABEL, type Listing } from '../lib/types'
import type { Near, Nearby } from '../lib/places'
import { placeLine } from './ListingRows'
import { NearbySection } from './Nearby'
import { ago, priceCheck, useRentStats } from '../lib/insights'
import { directionsUrl, fromMyPlace, km, useMyPlace, type MyPlace } from '../lib/myplace'
import { loadRoute, tripText, useTrips, type Trip } from '../lib/travel'
import { TravelMode } from './TravelMode'
import { MyPlacePicker } from './MyPlacePicker'
import { galleryFor } from '../lib/portalPhotos'
import { MoveInCost } from './MoveInCost'
import { PhotoGallery } from './PhotoGallery'
import { SaveButton } from './SaveButton'
import { ReviewLinks } from './ReviewLinks'
import { ScoreCard } from './ScoreCard'
import { BuildingRents } from './BuildingRents'
import { perSqft } from '../lib/sorts'

type Group = { title: string; rows: [string, string][] }

/** What the listing says, in three short lists instead of a wall of equal tiles. */
function details(l: Listing): Group[] {
  const d = l.details ?? {}
  const place: [string, string][] = []
  const terms: [string, string][] = []
  const supply: [string, string][] = []
  if (l.size_sqft) place.push(['Size', `${l.size_sqft} sq ft${d.carpet_sqft && d.carpet_sqft < l.size_sqft ? `, carpet ${d.carpet_sqft}` : ''}`])
  if (l.furnishing) place.push(['Furniture', { full: 'Furnished', semi: 'Semi-furnished', unfurnished: 'Unfurnished' }[l.furnishing]])
  if (d.floor) place.push(['Floor', d.floor])
  if (d.bathrooms) place.push(['Bathrooms', String(d.bathrooms)])
  if (d.balconies) place.push(['Balconies', String(d.balconies)])
  if (d.parking) place.push(['Parking', d.parking])
  if (d.facing) place.push(['Facing', d.facing])
  if (d.overlooking) place.push(['Overlooks', d.overlooking])
  if (d.flooring) place.push(['Flooring', d.flooring.replace(/,/g, ', ')])
  if (d.age) place.push(['Building age', d.age])
  if (d.society) place.push(['Building', d.society])
  if (l.gender && l.gender !== 'any') terms.push(['For', l.gender === 'female' ? 'Women' : 'Men'])
  else if (l.tenant_pref && l.tenant_pref !== 'any') terms.push(['For', l.tenant_pref === 'family' ? 'Families' : 'Bachelors'])
  if (l.food_included != null) terms.push(['Food', l.food_included ? 'Included' : 'Not included'])
  if (l.available_from) terms.push(['Available', new Date(l.available_from).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })])
  if (d.available) terms.push(['Move in', d.available])
  if (l.poster_kind) terms.push(['Posted by', ({ owner: 'Owner', tenant: 'Tenant', agent: 'Broker' } as Record<string, string>)[l.poster_kind] ?? 'Company'])
  if (l.posted_at) terms.push(['Posted', daysAgo(l.posted_at)])
  if (d.power) supply.push(['Power', d.power.replace('Powercut', 'power cuts')])
  if (d.water) supply.push(['Water', d.water])
  return [
    { title: 'The place', rows: place },
    { title: 'Who and when', rows: terms },
    { title: 'Water and power', rows: supply },
  ].filter((g) => g.rows.length > 0)
}

export function ListingDetail({
  l,
  headingLevel = 2,
  nearby = null,
  onPlace,
  repeats = [],
}: {
  l: Listing
  headingLevel?: 1 | 2
  nearby?: Nearby | null
  onPlace?: (p: Near) => void
  /** Other posts that look like the same flat. */
  repeats?: Listing[]
}) {
  const stats = useRentStats()
  const price = priceCheck(l, stats)
  const origin = useMyPlace()
  const away = origin ? fromMyPlace(origin, l.lat, l.lng) : null
  const seen = ago(l.last_seen_at)
  const [shared, setShared] = useState(false)

  const fromPortal = l.source === 'magicbricks' || l.source === 'squareyards' || l.source === 'propertywala' || l.source === 'telegram'
  const gallery = galleryFor(l)
  const terms = l.details?.terms ?? []
  const amenities = l.details?.amenities ?? []
  const landmarks = l.details?.landmarks ?? []
  const external = l.source_url
  const H = headingLevel === 1 ? 'h1' : 'h2'
  const link = `${location.origin}/l/${l.id}`

  const share = async () => {
    const text = `${kindLabel(l.kind)} in ${placeLine(l)}, ${rupees(l.rent)} a month`
    try {
      if (navigator.share) await navigator.share({ title: text, text, url: link })
      else {
        await navigator.clipboard.writeText(`${text}\n${link}`)
        setShared(true)
      }
    } catch {
      /* the person closed the share sheet */
    }
  }

  return (
    <article className="detail">
      {gallery && (
        <div className="detail__media">
          <PhotoGallery gallery={gallery} title={`${kindLabel(l.kind)} in ${placeLine(l)}`} sourceUrl={fromPortal ? l.source_url : null} />
          {/* On a phone the card opens on the photos: show the rent against typical straight away. */}
          {price && (
            <p className={`detail__tag tone tone--${price.tone}`} aria-hidden="true">
              {rupees(l.rent)} · {price.short}
            </p>
          )}
        </div>
      )}

      <div className="detail__head">
        <span className="detail__src">
          <span className="badge">{SOURCE_LABEL[l.source]}</span>
          {seen && <span className="small muted">Last seen there {seen}</span>}
        </span>
        <H className="detail__title">
          {kindLabel(l.kind)} in {placeLine(l)}
        </H>
        <p className="detail__rent">
          {rupees(l.rent)}
          {l.rent_max && l.rent_max > l.rent ? <span> to {rupees(l.rent_max)}</span> : null}
          <small> a month</small>
        </p>
        {perSqft(l) != null && <p className="small muted detail__persqft">{rupees(Math.round(perSqft(l)!))} per sq ft a month</p>}
        {price && (
          <p className={`price-check tone--${price.tone}`}>
            <strong>{price.short}.</strong> {price.long}
          </p>
        )}
      </div>

      <ScoreCard l={l} stats={stats} />

      {details(l).map((g) => (
        <div className="group" key={g.title}>
          <h3 className="detail__sub">{g.title}</h3>
          <dl className="spec">
            {g.rows.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
      {l.notes && <p className="note">{l.notes}</p>}
      {l.details?.society && <BuildingRents society={l.details.society} current={l} />}

      {terms.length > 0 && (
        <div className="group">
          <h3 className="detail__sub">Mentioned in the listing</h3>
          <ul className="chips">
            {terms.map((t) => (
              <li key={t} className={t === 'No brokerage' ? 'tag tag--good' : 'tag'}>
                {t.replace("'", '\u2019')}
              </li>
            ))}
          </ul>
        </div>
      )}

      {amenities.length > 0 && (
        <details className="amenities" open={amenities.length <= 8 || undefined}>
          <summary>
            <h3 className="detail__sub">Amenities ({amenities.length})</h3>
          </summary>
          <ul className="chips">
            {amenities.map((a) => (
              <li key={a} className="tag">
                {a}
              </li>
            ))}
          </ul>
        </details>
      )}

      {landmarks.length > 0 && (
        <div className="group">
          <h3 className="detail__sub">Landmarks the listing names</h3>
          <p className="small">{landmarks.join(', ')}</p>
        </div>
      )}

      {fromPortal && external && (
        <p className="small muted">
          To call or message the poster, open it on {SOURCE_LABEL[l.source]}. They ask you to sign in there.
        </p>
      )}

      <MoveInCost l={l} />

      <section className="commute" aria-labelledby="commute-title">
        <h3 id="commute-title">Your daily trip</h3>
        {origin && away != null && l.lat != null && l.lng != null ? (
          <>
            <TripLine l={l} origin={origin} away={away} />
            <div className="actions">
              <a className="btn btn--secondary" href={directionsUrl(origin, l.lat, l.lng)} target="_blank" rel="noopener noreferrer">
                Bus/metro time on Google Maps
              </a>
            </div>
          </>
        ) : null}
        <MyPlacePicker />
      </section>

      <NearbySection l={l} nearby={nearby} onPlace={onPlace} />

      {repeats.length > 0 && (
        <section className="repeats" aria-labelledby="repeats-title">
          <h3 id="repeats-title">Same flat, other posts</h3>
          <p className="small muted">These look like the same place posted again (same type, rent and area, close by). Compare who posted and what they ask.</p>
          <ul>
            {repeats.map((r) => (
              <li key={r.id}>
                <span>
                  {SOURCE_LABEL[r.source]}
                  {r.poster_kind ? `, ${{ owner: 'owner', tenant: 'tenant', agent: 'broker' }[r.poster_kind as string] ?? 'company'}` : ''}
                  {r.posted_at ? `, posted ${daysAgo(r.posted_at)}` : ''}
                </span>
                {r.source_url && (
                  <a href={r.source_url} target="_blank" rel="noopener noreferrer">
                    Open
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <ReviewLinks area={l.area_slug} locality={l.locality} society={l.details?.society} />

      <p className="note">
        Never pay a token or advance before seeing the place in person. If this listing looks fake, report it on {SOURCE_LABEL[l.source]} itself.{' '}
        <Link to="/safety">How to spot a rental scam</Link>
      </p>

      {/* Always in reach: what you came to do with a listing. */}
      <div className="detail__bar">
        {external && (
          <a className="btn btn--primary detail__go" href={external} target="_blank" rel="noopener noreferrer">
            {fromPortal ? `Open on ${SOURCE_LABEL[l.source]}` : 'Open the original post'}
          </a>
        )}
        {l.id && <SaveButton l={l} />}
        {l.id && (
          <button type="button" className="icon-btn" onClick={share} aria-label={shared ? 'Link copied' : 'Share this listing'} title={shared ? 'Link copied' : 'Share'}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">
              <path d={shared ? 'm9.5 16.2-4.2-4.2-1.1 1.1 5.3 5.3L20.8 7.1l-1.1-1.1-10.2 10.2Z' : 'M12 3.4 16.6 8l-1.1 1.1-2.7-2.7V15h-1.6V6.4L8.5 9.1 7.4 8 12 3.4ZM5 13h1.5v5.5h11V13H19v7H5v-7Z'} />
            </svg>
          </button>
        )}
      </div>
    </article>
  )
}

/** "≈ 25 min drive to Sector V · 6.8 km in a straight line", then the exact time once the route comes back. */
function TripLine({ l, origin, away }: { l: Listing; origin: MyPlace; away: number }) {
  const trips = useTrips()
  const [exact, setExact] = useState<Trip | null>(null)
  const { lat, lng } = l
  useEffect(() => {
    setExact(null)
    if (lat == null || lng == null || l.loc_approx) return
    let live = true
    loadRoute(origin, lat, lng, trips.mode).then((r) => live && r && setExact({ minutes: r.minutes, quality: 'exact' }))
    return () => {
      live = false
    }
  }, [lat, lng, l.loc_approx, origin, trips.mode])
  const trip = exact ?? trips.of(l)
  return (
    <>
      <TravelMode />
      <p>
        {trip && (
          <>
            <strong>{tripText(trip, trips.mode)}</strong> to {origin.label}
            {' · '}
          </>
        )}
        {km(away)} in a straight line{l.loc_approx ? ', roughly' : ''}.
      </p>
      {trip && (
        <p className="small muted">
          {trip.quality === 'exact'
            ? 'Routed on the road map, without traffic.'
            : trip.quality === 'about'
              ? 'Worked out from the route to the middle of the area, without traffic.'
              : 'A rough estimate from the straight line: the route service is busy or off.'}
        </p>
      )}
    </>
  )
}
