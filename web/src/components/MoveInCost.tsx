import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { monthlyExtras, moveInCost } from '../lib/costs'
import { chargeSummary, isLive, reportCharges, type ChargeReport, type ChargeSummary } from '../lib/data'
import { rupees, type Listing } from '../lib/types'
import { useSession } from './SignIn'

/** Money needed on day one, line by line, plus what it costs each month on top of rent. */
export function MoveInCost({ l }: { l: Listing }) {
  const [reported, setReported] = useState<ChargeSummary | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!l.id) return
    chargeSummary(l.id).then(setReported).catch(() => setReported(null))
  }, [l.id, tick])

  const { lines, total, unknown } = moveInCost(l, reported)
  const extras = monthlyExtras(l, reported)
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
      {reported && reported.reports > 0 && (
        <p className="small muted">
          Includes what {reported.reports} {reported.reports === 1 ? 'person' : 'people'} who visited said they were asked to pay.
        </p>
      )}
      <p className="small muted">Before paying anything, get the deposit, brokerage and electricity rate in writing, and pay only after you’ve seen the place.</p>
      {isLive && l.id && <ChargeForm l={l} onSaved={() => setTick((t) => t + 1)} />}
    </section>
  )
}

const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(/[^\d.]/g, '')))

function ChargeForm({ l, onSaved }: { l: Listing; onSaved: () => void }) {
  const session = useSession()
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ brokerage: '', deposit_months: '', maintenance: '', electricity_rate: '', lock_in_months: '', other_note: '' })
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle')
  const [err, setErr] = useState('')

  if (state === 'done') return <p className="small">Thanks. This helps the next person know the real cost.</p>
  if (!open)
    return (
      <p className="small">
        Visited it?{' '}
        {session ? (
          <button type="button" className="link-btn" onClick={() => setOpen(true)}>
            Tell others what you were asked to pay
          </button>
        ) : (
          <>
            <Link to="/mine">Sign in</Link> to tell others what you were asked to pay.
          </>
        )}
      </p>
    )

  const c: ChargeReport = {
    brokerage: num(f.brokerage),
    deposit_months: num(f.deposit_months),
    maintenance: num(f.maintenance),
    electricity_rate: num(f.electricity_rate),
    lock_in_months: num(f.lock_in_months),
    other_note: f.other_note.trim() || null,
  }
  const any = Object.values(c).some((v) => v != null)
  const field = (k: keyof typeof f, label: string, hint: string, mode: 'numeric' | 'decimal' = 'numeric') => (
    <label className="label">
      {label}
      <input className="input" inputMode={mode} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
      <span className="helper">{hint}</span>
    </label>
  )

  return (
    <form
      className="form card"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!any) return
        setState('busy')
        try {
          await reportCharges(l.id!, c)
          setState('done')
          onSaved()
        } catch (x) {
          setErr((x as Error).message)
          setState('error')
        }
      }}
    >
      <p className="small muted">Fill only what you were told. Leave the rest empty.</p>
      <div className="form__grid">
        {field('brokerage', 'Brokerage asked (₹)', 'Enter 0 if there was none.')}
        {field('deposit_months', 'Deposit (months of rent)', 'For example 2 or 1.5.', 'decimal')}
        {field('maintenance', 'Maintenance a month (₹)', '')}
        {field('electricity_rate', 'Electricity (₹ per unit)', 'If the owner charges per unit.', 'decimal')}
        {field('lock_in_months', 'Lock-in (months)', 'Months you must stay or lose the deposit.')}
      </div>
      <label className="label">
        Anything else they asked for? (optional)
        <input className="input" maxLength={160} value={f.other_note} onChange={(e) => setF({ ...f, other_note: e.target.value })} placeholder="For example: ₹2,000 for police verification" />
        <span className="helper">No names or phone numbers, please.</span>
      </label>
      {state === 'error' && <p className="form__error" role="alert">{err}</p>}
      <div className="actions">
        <button type="submit" className="btn btn--primary" disabled={!any || state === 'busy'} aria-busy={state === 'busy'}>
          {state === 'busy' ? 'Saving…' : 'Share'}
        </button>
        <button type="button" className="btn btn--secondary" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  )
}
