import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AREAS, ZONES } from '../lib/areas'
import { rentStats, type RentStat } from '../lib/data'
import { rupees, type Kind } from '../lib/types'

const COLS: { kind: Kind; label: string }[] = [
  { kind: '1bhk', label: '1 BHK' },
  { kind: '2bhk', label: '2 BHK' },
  { kind: 'pg', label: 'PG' },
]

export function AreasPage() {
  const [stats, setStats] = useState<RentStat[] | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    rentStats().then(setStats).catch(() => setError(true))
  }, [])

  const lookup = useMemo(() => {
    const m = new Map<string, RentStat>()
    for (const s of stats ?? []) m.set(`${s.area_slug}|${s.kind}`, s)
    return m
  }, [stats])

  return (
    <div className="container page">
      <div>
        <h1>Areas and typical rents</h1>
        <p className="lead muted">The middle rent of current listings in each area. A dash means too few listings to say.</p>
      </div>
      {error && <p className="form__error">Rents didn’t load. The area list still works.</p>}
      {ZONES.map((z) => (
        <section className="zone" key={z.id} aria-labelledby={`zone-${z.id}`}>
          <h2 id={`zone-${z.id}`}>{z.label}</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Area</th>
                  {COLS.map((c) => (
                    <th scope="col" className="num" key={c.kind}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {AREAS.filter((a) => a.zone === z.id).map((a) => (
                  <tr key={a.slug}>
                    <td>
                      <Link to={`/areas/${a.slug}`}>{a.name}</Link>
                    </td>
                    {COLS.map((c) => {
                      const s = lookup.get(`${a.slug}|${c.kind}`)
                      return (
                        <td className="num" key={c.kind}>
                          {stats === null ? '' : s && s.listings >= 3 ? rupees(s.median) : '–'}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  )
}
