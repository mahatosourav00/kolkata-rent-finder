import { useState } from 'react'
import { Link } from 'react-router-dom'
import { isLive, reportListing, revealContact } from '../lib/data'
import { daysAgo, kindLabel, rupees, SOURCE_LABEL, type Listing } from '../lib/types'
import type { Near, Nearby } from '../lib/places'
import { placeLine } from './ListingRows'
import { NearbySection } from './Nearby'
import { ago, priceCheck, useRentStats } from '../lib/insights'
import { directionsUrl, fromMyPlace, km, useMyPlace } from '../lib/myplace'
import { MyPlacePicker } from './MyPlacePicker'
import { galleryFor } from '../lib/portalPhotos'
import { MoveInCost } from './MoveInCost'
import { PhotoGallery } from './PhotoGallery'
import { SaveButton } from './SaveButton'
import { VisitFeedback } from './VisitFeedback'
import { useSession } from './SignIn'

const REASONS = [
  { id: 'taken', label: 'Already rented out' },
  { id: 'fake', label: 'Looks fake or a scam' },
  { id: 'broker', label: 'Broker posing as owner' },
  { id: 'wrong', label: 'Wrong rent or area' },
  { id: 'spam', label: 'Spam' },
]

function details(l: Listing): [string, string][] {
  const out: [string, string][] = []
  const d = l.details ?? {}
  if (l.size_sqft) out.push(['Size', `${l.size_sqft} sq ft${d.carpet_sqft && d.carpet_sqft < l.size_sqft ? `, carpet ${d.carpet_sqft}` : ''}`])
  if (d.floor) out.push(['Floor', d.floor])
  if (d.bathrooms) out.push(['Bathrooms', String(d.bathrooms)])
  if (d.balconies) out.push(['Balconies', String(d.balconies)])
  if (l.furnishing) out.push(['Furniture', { full: 'Furnished', semi: 'Semi-furnished', unfurnished: 'Unfurnished' }[l.furnishing]])
  if (l.gender && l.gender !== 'any') out.push(['For', l.gender === 'female' ? 'Women' : 'Men'])
  else if (l.tenant_pref && l.tenant_pref !== 'any') out.push(['For', l.tenant_pref === 'family' ? 'Families' : 'Bachelors'])
  if (l.food_included != null) out.push(['Food', l.food_included ? 'Included' : 'Not included'])
  if (l.available_from) out.push(['Available', new Date(l.available_from).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })])
  if (l.poster_kind) out.push(['Posted by', ({ owner: 'Owner', tenant: 'Tenant', agent: 'Broker' } as Record<string, string>)[l.poster_kind] ?? 'Company'])
  if (d.available) out.push(['Move in', d.available])
  if (d.parking) out.push(['Parking', d.parking])
  if (d.facing) out.push(['Facing', d.facing])
  if (d.overlooking) out.push(['Overlooks', d.overlooking])
  if (d.flooring) out.push(['Flooring', d.flooring.replace(/,/g, ', ')])
  if (d.age) out.push(['Building age', d.age])
  if (d.power) out.push(['Power', d.power.replace('Powercut', 'power cuts')])
  if (d.water) out.push(['Water', d.water])
  if (d.society) out.push(['Building or society', d.society])
  if (l.posted_at) out.push(['Posted', daysAgo(l.posted_at)])
  return out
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
  const session = useSession()
  const [contact, setContact] = useState<string | null>(null)
  const [reveal, setReveal] = useState<'idle' | 'busy' | 'none'>('idle')
  const [report, setReport] = useState<'closed' | 'open' | 'busy' | 'done' | 'error'>('closed')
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
          {l.rent_max ? <span> to {rupees(l.rent_max)}</span> : null}
          <small> a month</small>
        </p>
        {price && (
          <p className={`price-check tone--${price.tone}`}>
            <strong>{price.short}.</strong> {price.long}
          </p>
        )}
      </div>

      {gallery && <PhotoGallery gallery={gallery} title={`${kindLabel(l.kind)} in ${placeLine(l)}`} sourceUrl={fromPortal ? l.source_url : null} />}

      {details(l).length > 0 && (
        <dl className="facts-grid">
          {details(l).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {l.notes && <p className="note">{l.notes}</p>}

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

      <div className="actions">
        {external && (
          <a className="btn btn--primary" href={external} target="_blank" rel="noopener noreferrer">
            {fromPortal ? `Open on ${SOURCE_LABEL[l.source]}` : 'Open the original post'}
          </a>
        )}
        {!fromPortal && isLive && l.id && (
          contact ? (
            <a className="btn btn--secondary" href={`tel:${contact.replace(/[^\d+]/g, '')}`}>
              Call {contact}
            </a>
          ) : reveal === 'none' ? (
            <span className="muted small">No phone number given; use the original post.</span>
          ) : (
            <button
              type="button"
              className={external ? 'btn btn--secondary' : 'btn btn--primary'}
              disabled={reveal === 'busy'}
              aria-busy={reveal === 'busy'}
              onClick={async () => {
                setReveal('busy')
                const c = await revealContact(l.id!).catch(() => null)
                if (c) setContact(c)
                else setReveal('none')
              }}
            >
              {reveal === 'busy' ? 'Getting number…' : 'Show phone number'}
            </button>
          )
        )}
        {contact && (
          <a className="btn btn--secondary" href={`https://wa.me/${contact.replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}`} target="_blank" rel="noopener noreferrer">
            WhatsApp
          </a>
        )}
        {l.id && <SaveButton l={l} label />}
        {l.id && (
          <button type="button" className="btn btn--secondary" onClick={share}>
            {shared ? 'Link copied' : 'Share'}
          </button>
        )}
      </div>
      {fromPortal && external && (
        <p className="small muted">
          Everything {SOURCE_LABEL[l.source]} shows publicly is above. To call or message the poster, {SOURCE_LABEL[l.source]} asks you to sign in on their site.
        </p>
      )}

      <MoveInCost l={l} />

      <section className="commute" aria-labelledby="commute-title">
        <h3 id="commute-title">Your daily trip</h3>
        {origin && away != null && l.lat != null && l.lng != null ? (
          <>
            <p>
              <strong>{km(away)}</strong> from {origin.label} in a straight line{l.loc_approx ? ', roughly' : ''}. Roads add a bit more.
            </p>
            <div className="actions">
              <a className="btn btn--secondary" href={directionsUrl(origin, l.lat, l.lng)} target="_blank" rel="noopener noreferrer">
                Bus and metro route in Google Maps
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

      <VisitFeedback l={l} />

      <p className="note">
        Never pay a token or advance before seeing the place in person. <Link to="/safety">How to spot a rental scam</Link>
      </p>

      {isLive && l.id && (
        <section aria-label="Report this listing" className="report">
          {report === 'closed' && (
            <button type="button" className="link-btn" onClick={() => setReport('open')}>
              Report this listing
            </button>
          )}
          {report === 'done' && <p className="small">Thanks. Listings reported by three people are hidden until we check them.</p>}
          {(report === 'open' || report === 'busy' || report === 'error') &&
            (session ? (
              <fieldset>
                <legend>What’s wrong?</legend>
                <div className="chips">
                  {[...REASONS, ...(gallery ? [{ id: 'photo', label: 'Photos look wrong or fake' }] : [])].map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className="chip-btn"
                      disabled={report === 'busy'}
                      onClick={async () => {
                        setReport('busy')
                        try {
                          await reportListing(l.id!, r.id)
                          setReport('done')
                        } catch {
                          setReport('error')
                        }
                      }}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
                {report === 'error' && <p className="form__error">The report didn’t send. Check your connection and try again.</p>}
              </fieldset>
            ) : (
              <p className="small">
                <Link to="/mine">Sign in</Link> to report listings. This stops one person hiding other people’s posts.
              </p>
            ))}
        </section>
      )}
    </article>
  )
}
