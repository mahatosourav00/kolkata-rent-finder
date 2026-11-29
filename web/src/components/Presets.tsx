import { EMPTY } from './Finder'
import type { Filters } from '../lib/filters'

/** One-tap searches for the people who most often hunt for a room in Kolkata. */
export const PRESETS: { label: string; f: Partial<Filters> }[] = [
  { label: 'Near Sector V, under ₹15k', f: { area: 'sector-v', max: 15000 } },
  { label: 'PG for women near a metro', f: { kind: 'pg', gender: 'female', near: ['metro'] } },
  { label: 'Family 2 BHK, no broker', f: { kind: '2bhk', ownerOnly: true } },
  { label: 'Furnished 1 BHK near a metro', f: { kind: '1bhk', furnishing: 'full', near: ['metro'] } },
  { label: 'Under ₹7,500, this week', f: { max: 7500, days: 7 } },
]

export function Presets({ filters, onPick }: { filters: Filters; onPick: (f: Filters) => void }) {
  return (
    <div className="presets">
      <p className="presets__label">Start from</p>
      <ul className="presets__list">
        {PRESETS.map((p) => (
          <li key={p.label}>
            <button type="button" className="preset" onClick={() => onPick({ ...EMPTY, sort: filters.sort, ...p.f })}>
              {p.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
