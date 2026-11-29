import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getListing } from '../lib/data'
import { placeLine } from '../components/ListingRows'
import { MyPlacePicker } from '../components/MyPlacePicker'
import { SaveButton } from '../components/SaveButton'
import { thumbFor } from '../lib/portalPhotos'
import { moveInCost } from '../lib/costs'
import { priceCheck, useRentStats } from '../lib/insights'
import { fromMyPlace, km, useMyPlace } from '../lib/myplace'
import { distance } from '../lib/places'
import { removeSaved, saveAll, useSaved } from '../lib/saved'
import { daysAgo, kindLabel, rupees, SOURCE_LABEL, type Listing } from '../lib/types'

const MAX_COMPARE = 3

export function SavedPage() {
  const saved = useSaved()
  const stats = useRentStats()
  const origin = useMyPlace()
  const [picked, setPicked] = useState<string[]>([])
  const chosen = saved.filter((l) => picked.includes(l.id!))
  const [params, setParams] = useSearchParams()
  const sharedIds = (params.get('ids') ?? '').split(',').filter(Boolean).slice(0, 60)
  const sharedKey = sharedIds.join(',')
  const [shared, setShared] = useState<Listing[] | null>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!sharedKey) return setShared(null)
    let live = true
    Promise.all(sharedKey.split(',').map((id) => getListing(id).catch(() => null))).then((r) => live && setShared(r.filter((x): x is Listing => !!x)))
    return () => {
      live = false
    }
  }, [sharedKey])
  // The list travels as ids in a link: nothing is stored anywhere but the two phones.
  const shareList = async () => {
    const url = `${location.origin}/saved?ids=${saved.map((l) => l.id).join(',')}`
    try {
      if (navigator.share) await navigator.share({ title: 'My rental shortlist', text: `${saved.length} places I saved on Kolkata Rent Finder`, url })
      else {
        await navigator.clipboard.writeText(url)
        setCopied(true)
      }
    } catch {
      /* closed the share sheet */
    }
  }

  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= MAX_COMPARE ? p : [...p, id]))

  const near = (m: number | null | undefined) => (m == null ? 'None within 2 km' : distance(m))
  const ROWS: [string, (l: Listing) => string][] = [
    ['Rent', (l) => `${rupees(l.rent)} a month`],
    ['Against typical', (l) => priceCheck(l, stats)?.short ?? 'Too few to compare'],
    ['Money to move in', (l) => { const c = moveInCost(l); return `${c.unknown || c.lines.some((x) => x.estimate) ? 'about ' : ''}${rupees(c.total)}${c.unknown ? ' + unknowns' : ''}` }],
    ['Deposit', (l) => (l.deposit ? rupees(l.deposit) : 'Not given')],
    ['Brokerage', (l) => { const b = moveInCost(l).lines.find((x) => x.label === 'Brokerage')!; return b.amount == null ? 'Ask' : b.amount === 0 ? 'None' : `${b.estimate ? 'about ' : ''}${rupees(b.amount)}` }],
    ['Size', (l) => (l.size_sqft ? `${l.size_sqft} sq ft` : 'Not given')],
    ['Floor', (l) => l.details?.floor ?? 'Not given'],
    ['Bathrooms', (l) => (l.details?.bathrooms ? String(l.details.bathrooms) : 'Not given')],
    ['Furniture', (l) => (({ full: 'Furnished', semi: 'Semi-furnished', unfurnished: 'Unfurnished' }) as Record<string, string>)[l.furnishing ?? ''] ?? 'Not given'],
    ['For', (l) => (l.gender === 'female' ? 'Women' : l.gender === 'male' ? 'Men' : l.tenant_pref === 'family' ? 'Families' : l.tenant_pref === 'bachelors' ? 'Bachelors' : 'Anyone')],
    ['Posted by', (l) => (({ owner: 'Owner', tenant: 'Tenant', agent: 'Broker', operator: 'Company' }) as Record<string, string>)[l.poster_kind ?? ''] ?? 'Not given'],
    ['Metro', (l) => near(l.metro_m)],
    ['Railway station', (l) => near(l.rail_m)],
    ['Hospital', (l) => near(l.hospital_m)],
    ...(origin ? [[`From ${origin.label}`, (l: Listing) => { const m = fromMyPlace(origin, l.lat, l.lng); return m == null ? 'Unknown' : km(m) }] as [string, (l: Listing) => string]] : []),
    ['Posted', (l) => (l.posted_at ? daysAgo(l.posted_at) : 'Not given')],
  ]

  return (
    <div className="container page">
      <div>
        <h1>My list</h1>
        <p className="lead muted">Places you saved, kept on this phone only. Pick two or three to compare side by side.</p>
      </div>

      {sharedIds.length > 0 && (
        <section className="shared-list" aria-labelledby="shared-title">
          <h2 id="shared-title">A list someone shared</h2>
          {shared === null ? (
            <p className="muted">Loading…</p>
          ) : shared.length === 0 ? (
            <p className="muted">These places are no longer listed.</p>
          ) : (
            <>
              <ul className="saved">
                {shared.map((l) => (
                  <li key={l.id} className="saved__item">
                    <Link className="saved__main" to={`/?id=${l.id}`}>
                      <span className="row__thumb" aria-hidden="true">
                        {thumbFor(l) && <img src={thumbFor(l)!} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.hidden = true)} />}
                      </span>
                      <span className="row__rent">
                        {rupees(l.rent)}
                        <small> /month</small>
                      </span>
                      <span className="row__title">
                        {kindLabel(l.kind)} in {placeLine(l)}
                      </span>
                      <span className="row__meta">{SOURCE_LABEL[l.source]}</span>
                    </Link>
                    <div className="saved__tools">
                      <SaveButton l={l} />
                    </div>
                  </li>
                ))}
              </ul>
              <div className="actions">
                <button type="button" className="btn btn--primary" onClick={() => (saveAll(shared), setParams({}, { replace: true }))}>
                  Save all {shared.length} to my list
                </button>
                <button type="button" className="btn btn--secondary" onClick={() => setParams({}, { replace: true })}>
                  Close
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {saved.length === 0 ? (
        <div className="state">
          <h3>Nothing saved yet</h3>
          <p>Tap the heart on any listing to keep it here.</p>
          <Link className="btn btn--primary" to="/">
            Find places
          </Link>
        </div>
      ) : (
        <>
          <ul className="saved">
            {saved.map((l) => {
              const on = picked.includes(l.id!)
              return (
                <li key={l.id} className={on ? 'saved__item saved__item--on' : 'saved__item'}>
                  <Link className="saved__main" to={`/?id=${l.id}${l.area_slug ? `&area=${l.area_slug}` : ''}`}>
                    <span className="row__thumb" aria-hidden="true">
                      {thumbFor(l) && <img src={thumbFor(l)!} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.hidden = true)} />}
                    </span>
                    <span className="row__rent">
                      {rupees(l.rent)}
                      <small> /month</small>
                    </span>
                    <span className="row__title">
                      {kindLabel(l.kind)} in {placeLine(l)}
                    </span>
                    <span className="row__meta">{SOURCE_LABEL[l.source]}</span>
                  </Link>
                  <div className="saved__tools">
                    <SaveButton l={l} />
                    <button type="button" className="chip-btn chip-btn--sm" aria-pressed={on} disabled={!on && picked.length >= MAX_COMPARE} onClick={() => toggle(l.id!)}>
                      {on ? 'Comparing' : 'Compare'}
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
          <p className="small muted">
            {picked.length < 2 ? 'Pick two or three to compare.' : `Comparing ${picked.length}.`}{' '}
            <button type="button" className="link-btn" onClick={shareList}>
              {copied ? 'Link copied' : 'Share my list'}
            </button>{' '}
            ·{' '}
            <button type="button" className="link-btn" onClick={() => confirm('Remove all saved places from this phone?') && saved.forEach((l) => removeSaved(l.id!))}>
              Clear my list
            </button>
          </p>
          <MyPlacePicker />
        </>
      )}

      {chosen.length >= 2 && (
        <div className="compare-bar">
          <a className="btn btn--primary btn--block" href="#compare-title">
            See {chosen.length} side by side
          </a>
        </div>
      )}

      {chosen.length >= 2 && (
        <section aria-labelledby="compare-title">
          <h2 id="compare-title">Side by side</h2>
          <div className="table-wrap">
            <table className="compare">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="visually-hidden">Detail</span>
                  </th>
                  {chosen.map((l) => (
                    <th scope="col" key={l.id}>
                      {kindLabel(l.kind)} in {placeLine(l)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ROWS.map(([label, get]) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    {chosen.map((l) => (
                      <td key={l.id}>{get(l)}</td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <th scope="row">Listing</th>
                  {chosen.map((l) => (
                    <td key={l.id}>
                      {l.source_url ? (
                        <a href={l.source_url} target="_blank" rel="noopener noreferrer">
                          Open on {SOURCE_LABEL[l.source]}
                        </a>
                      ) : (
                        <Link to={`/l/${l.id}`}>Open</Link>
                      )}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="small muted">Distances are straight-line and rough where the exact spot isn’t known.</p>
        </section>
      )}
    </div>
  )
}
