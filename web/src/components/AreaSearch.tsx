import { useId, useMemo, useState } from 'react'
import { AREAS, areaBySlug, type Area } from '../lib/areas'

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Areas whose name or another name for them matches what was typed; names that start with it first. */
export function findAreas(q: string, limit = 8): Area[] {
  const t = norm(q)
  if (!t) return []
  const scored: [number, Area][] = []
  for (const a of AREAS) {
    const names = [a.name, ...a.aliases].map(norm)
    const score = names.some((n) => n.startsWith(t)) ? 0 : names.some((n) => n.split(' ').some((w) => w.startsWith(t))) ? 1 : names.some((n) => n.includes(t)) ? 2 : -1
    if (score >= 0) scored.push([score, a])
  }
  return scored.sort((x, y) => x[0] - y[0] || x[1].name.localeCompare(y[1].name)).slice(0, limit).map(([, a]) => a)
}

/** Type a few letters of an area and pick it. Replaces a dropdown of 80 names. */
export function AreaSearch({ value, onChange, autoFocus = false }: { value: string | null; onChange: (slug: string | null) => void; autoFocus?: boolean }) {
  const id = useId()
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const hits = useMemo(() => findAreas(q), [q])
  const current = areaBySlug(value)

  const pick = (a: Area) => {
    onChange(a.slug)
    setQ('')
  }

  if (current)
    return (
      <div className="area-pick">
        <span className="area-pick__label">Area</span>
        <div className="area-pick__on">
          <strong>{current.name}</strong>
          <button type="button" className="link-btn" onClick={() => onChange(null)}>
            Any area
          </button>
        </div>
      </div>
    )

  return (
    <div className="area-pick">
      <label className="area-pick__label" htmlFor={`${id}-q`}>
        Area
      </label>
      <input
        id={`${id}-q`}
        className="input"
        type="search"
        role="combobox"
        aria-expanded={hits.length > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={hits.length ? `${id}-${active}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        enterKeyHint="search"
        placeholder="All of Kolkata. Type to pick an area"
        value={q}
        autoFocus={autoFocus}
        onChange={(e) => {
          setQ(e.target.value)
          setActive(0)
        }}
        onKeyDown={(e) => {
          if (!hits.length) return
          if (e.key === 'ArrowDown') (e.preventDefault(), setActive((i) => (i + 1) % hits.length))
          if (e.key === 'ArrowUp') (e.preventDefault(), setActive((i) => (i - 1 + hits.length) % hits.length))
          if (e.key === 'Enter') (e.preventDefault(), pick(hits[active]))
        }}
      />
      {q.trim() && (
        <ul className="hits" id={`${id}-list`} role="listbox" aria-label="Matching areas">
          {hits.map((a, i) => (
            <li key={a.slug} id={`${id}-${i}`} role="option" aria-selected={i === active}>
              <button type="button" className="hit" tabIndex={-1} onClick={() => pick(a)}>
                <span className="hit__name">{a.name}</span>
              </button>
            </li>
          ))}
          {hits.length === 0 && <li className="small muted">No area by that name. Try a nearby one.</li>}
        </ul>
      )}
    </div>
  )
}
