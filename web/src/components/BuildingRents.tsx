import { useEffect, useState } from 'react'
import { buildingListings } from '../lib/data'
import { perSqft } from '../lib/sorts'
import { KINDS, rupees, type Kind, type Listing } from '../lib/types'

type Row = { kind: Kind; n: number; low: number; mid: number; high: number; perSqft: number | null; here: boolean }

/** Per type: how many are listed in the building now, the middle rent and the range. */
export function buildingTable(rows: Listing[], current: Listing): Row[] {
  const by = new Map<Kind, Listing[]>()
  for (const l of rows) by.set(l.kind, [...(by.get(l.kind) ?? []), l])
  return KINDS.filter((k) => by.has(k.id)).map((k) => {
    const list = by.get(k.id)!
    const rents = list.map((l) => l.rent).sort((a, b) => a - b)
    const per = list.map(perSqft).filter((v): v is number => v != null).sort((a, b) => a - b)
    return {
      kind: k.id,
      n: list.length,
      low: rents[0],
      mid: rents[Math.floor((rents.length - 1) / 2)],
      high: rents[rents.length - 1],
      perSqft: per.length ? Math.round(per[Math.floor((per.length - 1) / 2)]) : null,
      here: k.id === current.kind,
    }
  })
}

/** "This building": shown only when at least one other listing is in the same society. */
export function BuildingRents({ society, current }: { society: string; current: Listing }) {
  const [rows, setRows] = useState<Listing[] | null>(null)
  useEffect(() => {
    let live = true
    setRows(null)
    buildingListings(society)
      .then((r) => live && setRows(r))
      .catch(() => live && setRows([]))
    return () => {
      live = false
    }
  }, [society])
  if (!rows || rows.filter((r) => r.id !== current.id).length === 0) return null
  const table = buildingTable(rows, current)
  return (
    <section className="group building" aria-labelledby="building-title">
      <h3 id="building-title" className="detail__sub">
        In {society} now
      </h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Type</th>
              <th scope="col" className="num">Listed</th>
              <th scope="col" className="num">Middle rent</th>
              <th scope="col" className="num">Per sq ft</th>
            </tr>
          </thead>
          <tbody>
            {table.map((r) => (
              <tr key={r.kind} className={r.here ? 'building__here' : undefined}>
                <th scope="row">{KINDS.find((k) => k.id === r.kind)!.label}</th>
                <td className="num">{r.n}</td>
                <td className="num">
                  {rupees(r.mid)}
                  {r.n > 1 && r.low !== r.high && <span className="building__range">{rupees(r.low)} to {rupees(r.high)}</span>}
                </td>
                <td className="num">{r.perSqft ? rupees(r.perSqft) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">Current listings in the same building, from every site we read. A handy check on what this one asks.</p>
    </section>
  )
}
