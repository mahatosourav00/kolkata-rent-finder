import { useEffect, useMemo, useState } from 'react'
import { rentHistory, type RentPoint } from '../lib/data'
import { KINDS, rupees, type Kind } from '../lib/types'

/** Weekly middle rent for one area and one type: a single line, so no legend. */
export function RentTrend({ slug, areaLabel }: { slug: string; areaLabel: string }) {
  const [rows, setRows] = useState<RentPoint[] | null>(null)
  const [err, setErr] = useState(false)
  const [kind, setKind] = useState<Kind | null>(null)
  const [hover, setHover] = useState<number | null>(null)

  useEffect(() => {
    rentHistory(slug).then(setRows).catch(() => setErr(true))
  }, [slug])

  // One point per week (the last day seen that week), per type, needing 3+ listings.
  const series = useMemo(() => {
    const m = new Map<Kind, { week: string; median: number; listings: number }[]>()
    for (const r of rows ?? []) {
      if (r.listings < 3) continue
      const d = new Date(r.day)
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
      const week = d.toISOString().slice(0, 10)
      const list = m.get(r.kind) ?? []
      const last = list[list.length - 1]
      if (last && last.week === week) list[list.length - 1] = { week, median: r.median, listings: r.listings }
      else list.push({ week, median: r.median, listings: r.listings })
      m.set(r.kind, list)
    }
    return new Map([...m].filter(([, v]) => v.length >= 2))
  }, [rows])

  const kinds = KINDS.filter((k) => series.has(k.id))
  const active = kind && series.has(kind) ? kind : kinds[0]?.id ?? null

  if (err) return <p className="form__error">Rent trends didn’t load.</p>
  if (!rows) return null
  if (!active)
    return (
      <p className="muted">
        Rent trends appear here once we have a few weeks of data for {areaLabel}. Rents are recorded every day.
      </p>
    )

  const pts = series.get(active)!
  const W = 600, H = 220, L = 64, R = 16, T = 16, B = 32
  const lo = Math.min(...pts.map((p) => p.median))
  const hi = Math.max(...pts.map((p) => p.median))
  const pad = Math.max(500, (hi - lo) * 0.15)
  const step = niceStep((hi - lo + 2 * pad) / 3)
  const y0 = Math.floor((lo - pad) / step) * step
  const y1 = Math.ceil((hi + pad) / step) * step
  const x = (i: number) => L + (pts.length === 1 ? 0 : (i / (pts.length - 1)) * (W - L - R))
  const y = (v: number) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B)
  const ticks: number[] = []
  for (let v = y0; v <= y1 + 1; v += step) ticks.push(v)
  const fmt = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
  const label = KINDS.find((k) => k.id === active)!.label
  const first = pts[0].median
  const last = pts[pts.length - 1].median
  const change = Math.round(((last - first) / first) * 100)
  const h = hover != null ? pts[hover] : null

  return (
    <figure className="trend">
      {kinds.length > 1 && (
        <div className="chips" role="group" aria-label="Type of place">
          {kinds.map((k) => (
            <button key={k.id} type="button" className="chip-btn" aria-pressed={k.id === active} onClick={() => setKind(k.id)}>
              {k.label}
            </button>
          ))}
        </div>
      )}
      <figcaption>
        <strong>Middle rent for a {label}, week by week.</strong>{' '}
        {change === 0 ? 'About the same since ' : change > 0 ? `Up ${change}% since ` : `Down ${-change}% since `}
        {fmt(pts[0].week)}.
      </figcaption>
      <div className="trend__plot" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Middle ${label} rent in ${areaLabel}, from ${rupees(first)} to ${rupees(last)}`}>
          {ticks.map((v) => (
            <g key={v}>
              <line className="trend__grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} />
              <text className="trend__axis" x={L - 8} y={y(v)} textAnchor="end" dominantBaseline="middle">
                {rupees(v)}
              </text>
            </g>
          ))}
          <text className="trend__axis" x={x(0)} y={H - 8} textAnchor="start">
            {fmt(pts[0].week)}
          </text>
          <text className="trend__axis" x={x(pts.length - 1)} y={H - 8} textAnchor="end">
            {fmt(pts[pts.length - 1].week)}
          </text>
          {h && <line className="trend__cross" x1={x(hover!)} x2={x(hover!)} y1={T} y2={H - B} />}
          <polyline className="trend__line" points={pts.map((p, i) => `${x(i)},${y(p.median)}`).join(' ')} />
          {pts.map((p, i) => (
            <circle key={p.week} className="trend__dot" cx={x(i)} cy={y(p.median)} r={i === hover ? 5.5 : 4} />
          ))}
          {pts.map((p, i) => (
            <rect
              key={`hit-${p.week}`}
              x={x(i) - (W - L - R) / Math.max(1, pts.length - 1) / 2}
              y={T}
              width={(W - L - R) / Math.max(1, pts.length - 1)}
              height={H - T - B}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
              onTouchStart={() => setHover(i)}
            />
          ))}
        </svg>
        {h && (
          <div className="trend__tip" style={{ left: `${(x(hover!) / W) * 100}%` }} role="status">
            <strong>{rupees(h.median)}</strong>
            <span>
              Week of {fmt(h.week)}, {h.listings} listings
            </span>
          </div>
        )}
      </div>
      <details className="trend__table">
        <summary>Show as a table</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Week of</th>
              <th scope="col" className="num">Middle rent</th>
              <th scope="col" className="num">Listings</th>
            </tr>
          </thead>
          <tbody>
            {pts.map((p) => (
              <tr key={p.week}>
                <td>{fmt(p.week)}</td>
                <td className="num">{rupees(p.median)}</td>
                <td className="num">{p.listings}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}

function niceStep(raw: number): number {
  const mag = 10 ** Math.floor(Math.log10(Math.max(1, raw)))
  const n = raw / mag
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag
}
