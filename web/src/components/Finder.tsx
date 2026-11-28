import { AREAS, ZONES } from '../lib/areas'
import { FACILITIES } from '../lib/facilities'
import { BUDGET_STEPS, countExtra, type Filters, type Near } from '../lib/filters'
import { KINDS, rupees, type Kind, type Source } from '../lib/types'

const INDEX: Kind[] = ['rk', '1bhk', '2bhk', '3bhk', '4bhk', 'pg', 'shared']
const NEAR_OPTS: { id: Near; label: string }[] = [
  { id: 'metro', label: 'Metro within 1 km' },
  { id: 'rail', label: 'Railway station within 1 km' },
  { id: 'hospital', label: 'Hospital within 2 km' },
]

type Opt<T> = { value: T; label: string }

function Choices<T extends string | number | null>({
  legend, value, options, onPick,
}: { legend: string; value: T; options: Opt<T>[]; onPick: (v: T) => void }) {
  return (
    <fieldset className="group">
      <legend>{legend}</legend>
      <div className="chips">
        {options.map((o) => (
          <button key={String(o.value)} type="button" className="chip-btn" aria-pressed={value === o.value} onClick={() => onPick(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export const EMPTY: Filters = { kind: null, min: null, max: null, area: null, gender: null, furnishing: null, days: null, source: null, ownerOnly: false, near: [], has: [], sort: 'new' }

export function Finder({ filters, onChange }: { filters: Filters; onChange: (f: Filters) => void }) {
  const maxStep = filters.max ? Math.max(0, BUDGET_STEPS.findIndex((b) => b >= filters.max!)) : BUDGET_STEPS.length
  // The "from" slider: 0 is no minimum, i is BUDGET_STEPS[i - 1].
  const minStep = filters.min ? Math.max(1, BUDGET_STEPS.findIndex((b) => b >= filters.min!) + 1) : 0
  const extra = countExtra(filters)
  const budget =
    filters.min && filters.max ? `${rupees(filters.min)} to ${rupees(filters.max)}`
    : filters.min ? `From ${rupees(filters.min)}`
    : filters.max ? `Up to ${rupees(filters.max)}`
    : 'Any'
  const pickMin = (i: number) => {
    const min = i === 0 ? null : BUDGET_STEPS[i - 1]
    // Keep the range the right way round: push the top up past the new bottom.
    const max = min && filters.max && filters.max <= min ? (BUDGET_STEPS.find((b) => b > min) ?? null) : filters.max
    onChange({ ...filters, min, max })
  }
  const pickMax = (i: number) => {
    const max = i >= BUDGET_STEPS.length ? null : BUDGET_STEPS[i]
    const min = max && filters.min && filters.min >= max ? ([...BUDGET_STEPS].reverse().find((b) => b < max) ?? null) : filters.min
    onChange({ ...filters, min, max })
  }

  return (
    <div className="finder">
      <fieldset className="group">
        <legend>Looking for</legend>
        <div className="chips chips--kinds">
          <button type="button" className="chip-btn" aria-pressed={!filters.kind} onClick={() => onChange({ ...filters, kind: null })}>
            Any
          </button>
          {INDEX.map((k) => (
            <button
              key={k}
              type="button"
              className="chip-btn"
              aria-pressed={filters.kind === k}
              onClick={() => onChange({ ...filters, kind: filters.kind === k ? null : k })}
            >
              {KINDS.find((x) => x.id === k)!.short}
            </button>
          ))}
        </div>
      </fieldset>

      <label className="label">
        Area
        <select className="select" value={filters.area ?? ''} onChange={(e) => onChange({ ...filters, area: e.target.value || null })}>
          <option value="">All of Kolkata and around</option>
          {ZONES.map((z) => (
            <optgroup key={z.id} label={z.label}>
              {AREAS.filter((a) => a.zone === z.id).map((a) => (
                <option key={a.slug} value={a.slug}>
                  {a.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>

      <div className="group">
        <div className="range-head">
          <span>Monthly rent</span>
          <output htmlFor="budget-min budget-max" className="range-value">{budget}</output>
        </div>
        <label className="range-row" htmlFor="budget-min">
          <span>From</span>
          <input
            id="budget-min"
            className="range"
            type="range"
            min={0}
            max={BUDGET_STEPS.length}
            step={1}
            value={minStep}
            aria-valuetext={filters.min ? rupees(filters.min) : 'No minimum'}
            onChange={(e) => pickMin(Number(e.target.value))}
          />
        </label>
        <label className="range-row" htmlFor="budget-max">
          <span>Up to</span>
          <input
            id="budget-max"
            className="range"
            type="range"
            min={0}
            max={BUDGET_STEPS.length}
            step={1}
            value={maxStep}
            aria-valuetext={filters.max ? rupees(filters.max) : 'No maximum'}
            onChange={(e) => pickMax(Number(e.target.value))}
          />
        </label>
      </div>

      <details className="more" open={extra > 0 || undefined}>
        <summary>{extra ? `More filters (${extra} on)` : 'More filters'}</summary>
        <div className="more__body">
          <fieldset className="group">
            <legend>Close to</legend>
            <div className="chips">
              {NEAR_OPTS.map((o) => {
                const on = filters.near.includes(o.id)
                return (
                  <button
                    key={o.id}
                    type="button"
                    className="chip-btn"
                    aria-pressed={on}
                    onClick={() => onChange({ ...filters, near: on ? filters.near.filter((x) => x !== o.id) : [...filters.near, o.id] })}
                  >
                    {o.label}
                  </button>
                )
              })}
            </div>
          </fieldset>
          <fieldset className="group">
            <legend>Must have</legend>
            <div className="chips">
              {FACILITIES.map((o) => {
                const on = filters.has.includes(o.id)
                return (
                  <button
                    key={o.id}
                    type="button"
                    className="chip-btn"
                    aria-pressed={on}
                    onClick={() => onChange({ ...filters, has: on ? filters.has.filter((x) => x !== o.id) : [...filters.has, o.id] })}
                  >
                    {o.label}
                  </button>
                )
              })}
            </div>
            <p className="muted small">Most listings don't say, so each one you pick leaves far fewer results.</p>
          </fieldset>
          <Choices
            legend="Who is it for"
            value={filters.gender}
            options={[{ value: null, label: 'Anyone' }, { value: 'female', label: 'Women' }, { value: 'male', label: 'Men' }]}
            onPick={(gender) => onChange({ ...filters, gender })}
          />
          <Choices
            legend="Furniture"
            value={filters.furnishing}
            options={[
              { value: null, label: 'Any' },
              { value: 'full', label: 'Furnished' },
              { value: 'semi', label: 'Semi' },
              { value: 'unfurnished', label: 'Empty' },
            ]}
            onPick={(furnishing) => onChange({ ...filters, furnishing })}
          />
          <Choices
            legend="Posted within"
            value={filters.days}
            options={[{ value: null, label: 'Any time' }, { value: 3, label: '3 days' }, { value: 7, label: 'A week' }, { value: 30, label: 'A month' }]}
            onPick={(days) => onChange({ ...filters, days })}
          />
          <Choices<Source | null>
            legend="From"
            value={filters.source}
            options={[
              { value: null, label: 'All sites' },
              { value: 'magicbricks', label: 'Magicbricks' },
              { value: 'squareyards', label: 'Square Yards' },
              { value: 'propertywala', label: 'PropertyWala' },
              { value: 'telegram', label: 'Telegram' },
              { value: 'community', label: 'Posted here' },
              { value: 'facebook', label: 'Facebook' },
            ]}
            onPick={(source) => onChange({ ...filters, source })}
          />
          <label className="switch">
            <input type="checkbox" checked={filters.ownerOnly} onChange={(e) => onChange({ ...filters, ownerOnly: e.target.checked })} />
            <span>Only owners and tenants, no brokers</span>
          </label>
        </div>
      </details>
    </div>
  )
}
