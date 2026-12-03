import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { isLive, sourceHealth } from '../lib/data'
import { MAX_AGE_DAYS } from '../lib/filters'
import { ago } from '../lib/insights'
import { RECIPE } from '../lib/score'
import { SOURCE_LABEL, type Listing, type Source } from '../lib/types'

const and = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)

/** One quiet line under the count: which sites these come from and how fresh they are. */
export function Freshness({ points }: { points: Listing[] }) {
  const [last, setLast] = useState<string | null>(null)
  useEffect(() => {
    if (!isLive) return
    sourceHealth()
      .then((runs) => setLast((runs as { started_at: string; ok: boolean }[]).find((r) => r.ok)?.started_at ?? null))
      .catch(() => setLast(null))
  }, [])
  const sites = [...new Set(points.map((p) => p.source))].filter((s): s is Source => s in SOURCE_LABEL).map((s) => SOURCE_LABEL[s])
  if (sites.length === 0) return null
  const when = isLive ? (last ? `, collected ${ago(last)}` : '') : ', from a saved sample'
  return (
    <p className="freshness">
      From {and(sites)}
      {when}.
    </p>
  )
}

/** How every number on the page is worked out, in plain words, folded away until asked for. */
export function MethodNote({ onGuide }: { onGuide?: () => void }) {
  return (
    <details className="method">
      <summary>How we work out these numbers</summary>
      <ul>
        <li>
          <strong>Typical rent</strong> is the middle rent of current listings of the same type in the same area. We only compare when there are at least 5 of them.
        </li>
        <li>
          <strong>~₹ on the map</strong> is the typical rent of a group of pins. It’s a geometric mean, so one typo can’t drag it up.
        </li>
        <li>
          <strong>Check this price</strong> means the rent is more than three times the typical one, or under a third of it. It’s usually a typo or a sale price.
        </li>
        <li>
          <strong>The score</strong> (out of 10): {RECIPE}
        </li>
        <li>Listings first posted more than {MAX_AGE_DAYS} days ago are left out, and the same flat posted twice is shown once.</li>
        <li>Distances are straight lines to places on OpenStreetMap and Overture Maps; roads add a bit.</li>
      </ul>
      <p className="small method__links">
        <Link to="/about">Where listings come from</Link>
        {onGuide && (
          <button type="button" className="link-btn" onClick={onGuide}>
            Show the guide again
          </button>
        )}
      </p>
    </details>
  )
}
