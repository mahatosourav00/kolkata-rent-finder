import { monthlyExtras, moveInCost } from '../lib/costs'
import { rupees, type Listing } from '../lib/types'

/** Money needed on day one, line by line, plus what it costs each month on top of rent. */
export function MoveInCost({ l }: { l: Listing }) {
  const { lines, total, unknown } = moveInCost(l)
  const extras = monthlyExtras(l)
  const estimated = lines.some((x) => x.estimate)

  return (
    <section className="costs" aria-labelledby="costs-title">
      <h3 id="costs-title">Money to move in</h3>
      <p className="costs__total">
        {estimated || unknown ? 'About ' : ''}
        <strong>{rupees(total)}</strong>
        {unknown ? ` plus ${unknown === 1 ? 'one charge' : `${unknown} charges`} not stated` : ''}
      </p>
      <table className="costs__table">
        <tbody>
          {lines.map((x) => (
            <tr key={x.label}>
              <th scope="row">
                {x.label}
                <span className="costs__note">{x.note}</span>
              </th>
              <td className="num">{x.amount == null ? 'Ask' : x.amount === 0 ? 'None' : `${x.estimate ? 'about ' : ''}${rupees(x.amount)}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {extras.length > 0 && (
        <div className="costs__monthly">
          <h4>Each month, on top of rent</h4>
          <ul className="chips">
            {extras.map((e) => (
              <li key={e} className="tag">
                {e}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="small muted">Before paying anything, get the deposit, brokerage and electricity rate in writing, and pay only after you’ve seen the place.</p>
    </section>
  )
}
