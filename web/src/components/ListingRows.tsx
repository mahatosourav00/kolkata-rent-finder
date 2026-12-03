import { Link } from 'react-router-dom'
import { areaName } from '../lib/areas'
import type { RentStat } from '../lib/data'
import { priceCheck } from '../lib/insights'
import { fromMyPlace, km, useMyPlace } from '../lib/myplace'
import { tripText, useTrips } from '../lib/travel'
import { daysAgo, kindLabel, rupees, SOURCE_LABEL, type Listing } from '../lib/types'
import { thumbFor } from '../lib/portalPhotos'
import { SaveButton } from './SaveButton'
import { ScoreChip } from './ScoreCard'

export function facts(l: Listing): string[] {
  const out: string[] = []
  if (l.furnishing) out.push({ full: 'Furnished', semi: 'Semi-furnished', unfurnished: 'Unfurnished' }[l.furnishing])
  if (l.gender && l.gender !== 'any') out.push(l.gender === 'female' ? 'For women' : 'For men')
  if (l.tenant_pref && l.tenant_pref !== 'any') out.push(l.tenant_pref === 'family' ? 'Families' : 'Bachelors')
  if (l.size_sqft) out.push(`${l.size_sqft} sq ft`)
  if (l.poster_kind === 'owner') out.push('Owner')
  if (l.poster_kind === 'agent') out.push('Broker')
  return out
}

export function placeLine(l: Listing): string {
  const area = areaName(l.area_slug)
  if (l.locality && area && !area.toLowerCase().includes(l.locality.toLowerCase())) return `${l.locality}, ${area}`
  return area ?? l.locality ?? 'Kolkata'
}

export function ListingRows({
  rows,
  selected,
  onFocus,
  onSelect,
  stats = null,
  repeats,
}: {
  rows: Listing[]
  selected?: string | null
  onFocus?: (l: Listing | null) => void
  /** When given, a plain click opens the listing in place; the link still works for new tabs. */
  onSelect?: (l: Listing) => void
  stats?: Map<string, RentStat> | null
  /** Other posts of the same flat, keyed by the main listing's id. */
  repeats?: Map<string, Listing[]>
}) {
  const origin = useMyPlace()
  const trips = useTrips()
  return (
    <ul className="rows">
      {rows.map((l) => {
        const price = priceCheck(l, stats)
        const away = origin ? fromMyPlace(origin, l.lat, l.lng) : null
        const trip = origin ? trips.of(l) : null
        const more = (l.id && repeats?.get(l.id)?.length) || 0
        const thumb = thumbFor(l)
        const noBroker = l.details?.terms?.includes('No brokerage')
        return (
          <li className="row" key={l.id}>
            <Link
              to={`/l/${l.id}`}
              className="row__main"
              aria-current={selected === l.id ? 'true' : undefined}
              onClick={
                onSelect &&
                ((e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
                  e.preventDefault()
                  onSelect(l)
                })
              }
              onMouseEnter={onFocus && (() => onFocus(l))}
              onMouseLeave={onFocus && (() => onFocus(null))}
              onFocus={onFocus && (() => onFocus(l))}
              onBlur={onFocus && (() => onFocus(null))}
            >
              <span className="row__thumb" aria-hidden="true">
                {thumb && (
                  <img src={thumb} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.hidden = true)} />
                )}
              </span>
              <span className="row__rent">
                {rupees(l.rent)}
                {l.rent_max && l.rent_max > l.rent ? <small> to {rupees(l.rent_max)}</small> : null}
                <small> /month</small>
              </span>
              <span className="row__title">
                {kindLabel(l.kind)} in {placeLine(l)}
              </span>
              {facts(l).length > 0 && <span className="row__facts">{facts(l).join(', ')}</span>}
              <span className="row__extra">
                <ScoreChip l={l} stats={stats} />
                {price && <span className={`signal signal--${price.tone}`}>{price.short}</span>}
                {noBroker && <span className="signal signal--below">No brokerage</span>}
              </span>
              <span className="row__meta">
                {SOURCE_LABEL[l.source]}
                {l.posted_at ? `, posted ${daysAgo(l.posted_at)}` : ''}
                {away != null && origin ? `, ${trip ? `${tripText(trip, trips.mode)} · ` : ''}${km(away)} from ${origin.label}` : ''}
                {more > 0 ? (more === 1 ? ', posted twice' : `, posted ${more + 1} times`) : ''}
              </span>
            </Link>
            <span className="row__save">
              <SaveButton l={l} />
            </span>
          </li>
        )
      })}
    </ul>
  )
}

export function RowsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading listings">
      {Array.from({ length: 6 }, (_, i) => (
        <div className="skeleton-row" key={i} />
      ))}
    </div>
  )
}
