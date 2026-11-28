import { portalLinks } from '../lib/portals'
import type { Kind } from '../lib/types'

export function Portals({ kind, max, area, title = 'Search these sites too' }: { kind?: Kind | null; max?: number | null; area?: string | null; title?: string }) {
  return (
    <section className="portals" aria-labelledby="portals-title">
      <h2 id="portals-title">{title}</h2>
      <p className="small muted">These sites don’t let us collect their listings, so they open in a new tab.</p>
      <ul>
        {portalLinks({ kind, max, area }).map((p) => (
          <li key={p.site}>
            <a href={p.href} target="_blank" rel="noopener noreferrer">
              {p.site}
            </a>
            <span className="small muted">{p.prefilled ? 'with your filters' : 'Kolkata rentals; pick your area there'}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
