import type { RentStat } from '../lib/data'
import { RECIPE, scoreOf } from '../lib/score'
import type { Listing } from '../lib/types'

/** The score as a small taxi-yellow plate, the way it appears in the list. */
export function ScoreChip({ l, stats }: { l: Listing; stats: Map<string, RentStat> | null }) {
  const s = scoreOf(l, stats)
  return (
    <span className="score-chip" title={`Rent Finder score ${s.total} out of 10`} aria-label={`Score ${s.total} out of 10`}>
      {s.total.toFixed(1)}
    </span>
  )
}

/** The score in the listing card, with every part and the recipe, so nothing is a black box. */
export function ScoreCard({ l, stats }: { l: Listing; stats: Map<string, RentStat> | null }) {
  const s = scoreOf(l, stats)
  return (
    <section className="scorecard" aria-labelledby="score-title">
      <div className="scorecard__top">
        <p className="scorecard__plate" aria-hidden="true">
          {s.total.toFixed(1)}
          <small>/10</small>
        </p>
        <div>
          <h3 id="score-title" className="detail__sub">
            Rent Finder score <span className="visually-hidden">{s.total} out of 10</span>
          </h3>
          <p className="small muted">How this place compares, from what the listing and the map tell us.</p>
        </div>
      </div>
      <ul className="scorecard__parts">
        {s.parts.map((p) => (
          <li key={p.id}>
            <span className="scorecard__label">{p.label}</span>
            <span className="scorecard__bar" aria-hidden="true">
              <span style={{ width: `${(p.score ?? 0) * 10}%` }} />
            </span>
            <span className="scorecard__n">{p.score == null ? '–' : p.score.toFixed(1)}</span>
            <span className="scorecard__why">{p.why}</span>
          </li>
        ))}
      </ul>
      <p className="scorecard__recipe">{RECIPE} A part we can’t judge counts as an average 5.</p>
    </section>
  )
}
