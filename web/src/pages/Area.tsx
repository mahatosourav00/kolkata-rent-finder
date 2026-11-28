import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AreaFacilities, AreaTrips, NearbyAreas } from '../components/AreaFacts'
import { AreaReviews } from '../components/AreaReviews'
import { Portals } from '../components/Portals'
import { RentTrend } from '../components/RentTrend'
import { useRentStats } from '../lib/insights'
import { areaBySlug, ZONES } from '../lib/areas'
import { rentStats, type RentStat } from '../lib/data'
import { KINDS, rupees } from '../lib/types'
import { NotFound } from './NotFound'

export function AreaPage() {
  const { slug } = useParams()
  const area = areaBySlug(slug)
  const [stats, setStats] = useState<RentStat[] | null>(null)
  const [error, setError] = useState(false)
  const allStats = useRentStats()

  useEffect(() => {
    rentStats()
      .then((all) => setStats(all.filter((s) => s.area_slug === slug)))
      .catch(() => setError(true))
  }, [slug])

  if (!area) return <NotFound />
  const rows = KINDS.map((k) => ({ k, s: stats?.find((x) => x.kind === k.id) })).filter((r) => r.s)
  const headline = rows.find((r) => r.k.id === '1bhk') ?? rows.find((r) => r.k.id === '2bhk') ?? rows[0]
  const total = rows.reduce((n, r) => n + r.s!.listings, 0)

  return (
    <>
      <section className="container area-hero">
        <div className="card card--hero">
          <p>{ZONES.find((z) => z.id === area.zone)?.label}</p>
          <h1>{area.name}</h1>
          {headline && headline.s!.listings >= 3 && (
            <p className="figure">
              {rupees(headline.s!.median)}
              <small>Middle rent for a {headline.k.label} here, from {headline.s!.listings} current listings</small>
            </p>
          )}
        </div>
      </section>
      <div className="container page">
        <div className="actions">
          <Link className="btn btn--primary" to={`/?area=${area.slug}&view=list`}>
            {total ? `See ${total} listings in ${area.name}` : `Search ${area.name}`}
          </Link>
          <Link className="btn btn--secondary" to={`/?area=${area.slug}`}>
            Show on the map
          </Link>
        </div>
        <section aria-labelledby="rents">
          <h2 id="rents">Rent by type</h2>
          {error && <p className="form__error">Rents didn’t load. Try again in a minute.</p>}
          {stats && rows.length === 0 && <p className="muted">No current listings here yet. The sites below may have some.</p>}
          {rows.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Type</th>
                    <th scope="col" className="num">Most pay between</th>
                    <th scope="col" className="num">Middle</th>
                    <th scope="col" className="num">Listings</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ k, s }) => (
                    <tr key={k.id}>
                      <td>
                        <Link to={`/?area=${area.slug}&kind=${k.id}`}>{k.label}</Link>
                      </td>
                      <td className="num">{s!.listings >= 4 ? `${rupees(s!.p25)} to ${rupees(s!.p75)}` : '–'}</td>
                      <td className="num">{rupees(s!.median)}</td>
                      <td className="num">{s!.listings}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <section aria-labelledby="trend">
          <h2 id="trend">How rents are moving</h2>
          <RentTrend slug={area.slug} areaLabel={area.name} />
        </section>
        <section aria-labelledby="facilities">
          <h2 id="facilities">What’s around</h2>
          <AreaFacilities area={area} />
        </section>
        <section aria-labelledby="trips">
          <h2 id="trips">Getting to the main places</h2>
          <AreaTrips area={area} />
        </section>
        <section aria-labelledby="reviews">
          <h2 id="reviews">What people here say</h2>
          <AreaReviews slug={area.slug} name={area.name} />
        </section>
        <section aria-labelledby="nearby-areas">
          <h2 id="nearby-areas">Areas next door</h2>
          <NearbyAreas area={area} stats={allStats} />
        </section>
        <Portals area={area.slug} title={`Search ${area.name} on other sites`} />
      </div>
    </>
  )
}
