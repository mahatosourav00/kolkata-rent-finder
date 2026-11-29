import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { findAreas } from '../components/AreaSearch'
import { AREAS, ZONES, type Area } from '../lib/areas'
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
  const [q, setQ] = useState('')
  useEffect(() => {
    rentStats().then(setStats).catch(() => setError(true))
  }, [])

  const lookup = useMemo(() => {
    const m = new Map<string, RentStat>()
    for (const s of stats ?? []) m.set(`${s.area_slug}|${s.kind}`, s)
    return m
  }, [stats])

  const hits = q.trim() ? findAreas(q, 40) : null
  const row = (a: Area) => (
    <li key={a.slug}>
      <Link className="area-row" to={`/areas/${a.slug}`}>
        <span className="area-row__name">{a.name}</span>
        <dl className="area-row__rents">
          {COLS.map((c) => {
            const s = lookup.get(`${a.slug}|${c.kind}`)
            return (
              <div key={c.kind}>
                <dt>{c.label}</dt>
                <dd>{stats === null ? '' : s && s.listings >= 3 ? rupees(s.median) : '–'}</dd>
              </div>
            )
          })}
        </dl>
      </Link>
    </li>
  )

  return (
    <div className="container page">
      <div>
        <h1>Areas and typical rents</h1>
        <p className="lead muted">The middle rent of current listings in each area. A dash means too few listings to say.</p>
      </div>
      <label className="label areas-find">
        Find an area
        <input className="input" type="search" placeholder="Salt Lake, Behala, Howrah…" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" />
      </label>
      {error && <p className="form__error">Rents didn’t load. The area list still works.</p>}
      {hits ? (
        hits.length ? (
          <ul className="area-list">{hits.map(row)}</ul>
        ) : (
          <p className="muted">No area by that name. Try a nearby one.</p>
        )
      ) : (
        ZONES.map((z) => (
          <section className="zone" key={z.id} aria-labelledby={`zone-${z.id}`}>
            <h2 id={`zone-${z.id}`}>{z.label}</h2>
            <ul className="area-list">{AREAS.filter((a) => a.zone === z.id).map(row)}</ul>
          </section>
        ))
      )}
    </div>
  )
}
