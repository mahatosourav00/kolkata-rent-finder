import { useEffect, useState } from 'react'
import { sourceHealth } from '../lib/data'

type Run = { source: string; started_at: string; ok: boolean | null; fetched: number }

export function AboutPage() {
  const [runs, setRuns] = useState<Run[]>([])
  useEffect(() => {
    sourceHealth().then((r) => setRuns(r as Run[]))
  }, [])
  const latest = [...new Map(runs.map((r) => [r.source, r])).values()]

  return (
    <div className="container page">
      <article className="prose">
        <h1>Where listings come from</h1>
        <p className="lead">Kolkata Rent Finder gathers rentals from several places into one search, free and without ads.</p>
        <h2>Collected every six hours</h2>
        <p>
          Magicbricks rentals and PGs, and Square Yards rentals. We read their public search pages slowly, follow their
          robots.txt rules and stop if a site blocks us. We keep only facts (type, rent, area, date) and a link back. Photos,
          descriptions and contact details stay on the original site.
        </p>
        <h2>Added by people</h2>
        <p>Owners and tenants post rooms here, and anyone can add a link to a post they found on Facebook or elsewhere.</p>
        <h2>Linked, not collected</h2>
        <p>99acres, Housing.com, OLX and Facebook groups don’t allow collection, so we link to their Kolkata searches instead.</p>
        <h2>Removal requests</h2>
        <p>
          If you run one of these sites or posted a listing and want it removed,{' '}
          <a href="https://github.com/mahatosourav00/kolkata-rent-finder/issues">open an issue on the project’s GitHub page</a> and we will take it
          down.
        </p>
        {latest.length > 0 && (
          <>
            <h2>Last collection</h2>
            <table>
              <thead>
                <tr>
                  <th scope="col">Source</th>
                  <th scope="col">When</th>
                  <th scope="col" className="num">Listings</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {latest.map((r) => (
                  <tr key={r.source}>
                    <td>{r.source}</td>
                    <td>{new Date(r.started_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                    <td className="num">{r.fetched}</td>
                    <td>{r.ok ? 'Working' : r.ok === false ? 'Failed' : 'Running'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </article>
    </div>
  )
}
