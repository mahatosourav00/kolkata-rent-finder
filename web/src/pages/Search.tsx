import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { EMPTY, Finder } from '../components/Finder'
import { ListingDetail } from '../components/ListingDetail'
import { ListingRows, RowsSkeleton } from '../components/ListingRows'
import { MyPlacePicker } from '../components/MyPlacePicker'
import { useNearby } from '../components/Nearby'
import { Portals } from '../components/Portals'
import { ThemeToggle } from '../components/ThemeToggle'
import { Freshness, MethodNote } from '../components/DataNotes'
import { firstVisit, Guide } from '../components/Guide'
import { Presets } from '../components/Presets'
import { downloadCsv, toCsv } from '../lib/csv'
import { byScore } from '../lib/score'
import { SORT_LABEL } from '../lib/sorts'
import { PEEK_PX, halfPx, useSheetDrag, type Snap } from '../components/Sheet'
import { areaBySlug } from '../lib/areas'
import { getListing, isLive, mapPoints, PAGE, searchListings } from '../lib/data'
import { countExtra, readFilters, writeFilters, type Filters, type Sort } from '../lib/filters'
import { useTheme } from '../lib/theme'
import { groupRepeats, useRentStats } from '../lib/insights'
import { useMyPlace, usePicking } from '../lib/myplace'
import { useTrips } from '../lib/travel'
import { useSaved } from '../lib/saved'
import type { Near } from '../lib/places'
import { KINDS, rupees, type Kind, type Listing } from '../lib/types'

// MapLibre is large; load it after the panel so the search is usable first.
const MapView = lazy(() => import('../components/MapView').then((m) => ({ default: m.MapView })))
const wide = matchMedia('(min-width: 60rem)')
const useWide = () => useSyncExternalStore((cb) => (wide.addEventListener('change', cb), () => wide.removeEventListener('change', cb)), () => wide.matches)

type Load<T> = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ok'; data: T }

const PANEL_W = 400 // matches --panel-w
const CARD_W = 420 // matches --card-w
const CARD_SHARE = 0.72 // the phone's listing sheet covers this much of the map (matches .card-panel top: 28%)
const QUICK_KINDS: Kind[] = ['rk', '1bhk', '2bhk', '3bhk', 'pg', 'shared', '4bhk']
const SNAPS: Record<string, Snap> = { half: 'half', list: 'full' }

/** One line for the search bar: what kind and what rent, in words. */
function summary(f: Filters, extra: number) {
  const kind = f.kind ? KINDS.find((k) => k.id === f.kind)!.label : 'Any type'
  const rent = f.min && f.max ? `${rupees(f.min)} to ${rupees(f.max)}` : f.min ? `from ${rupees(f.min)}` : f.max ? `up to ${rupees(f.max)}` : 'any rent'
  return `${kind}, ${rent}${extra ? `, ${extra} more` : ''}`
}

export function SearchPage() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const filters = useMemo(() => readFilters(params), [params])
  const snap: Snap = SNAPS[params.get('view') ?? ''] ?? 'peek'
  const filtersOpen = params.get('filters') != null
  const openId = params.get('id')
  const isWide = useWide()
  const theme = useTheme()
  const panel = useRef<HTMLElement>(null)
  const [page, setPage] = useState(0)
  const [list, setList] = useState<Load<{ rows: Listing[]; total: number }>>({ state: 'loading' })
  const [points, setPoints] = useState<Listing[]>([])
  const [retry, setRetry] = useState(0)
  const [focus, setFocus] = useState<Listing | null>(null)
  const [open, setOpen] = useState<Listing | null>(null)
  const [focusArea, setFocusArea] = useState(false)
  const [guide, setGuide] = useState(firstVisit)
  const key = writeFilters(filters).toString()
  const origin = useMyPlace()
  const trips = useTrips()
  const picking = usePicking()
  const saved = useSaved()
  const stats = useRentStats()
  // Closest-first needs a place; without one fall back to the best match.
  const sortBy: Sort = filters.sort === 'near' && !origin ? 'best' : filters.sort
  // Shortest trip re-ranks when the routed times arrive or the mode changes.
  const originKey = sortBy === 'near' && origin ? `${origin.lat},${origin.lng},${trips.mode},${trips.routed}` : ''

  useEffect(() => setPage(0), [key])

  useEffect(() => {
    let live = true
    if (page === 0) setList({ state: 'loading' })
    searchListings({ ...filters, sort: sortBy }, page, sortBy === 'near' ? origin : null, sortBy === 'near' ? (l) => trips.of(l)?.minutes ?? null : null)
      .then((data) => live && setList({ state: 'ok', data }))
      .catch((e: Error) => live && setList({ state: 'error', message: e.message }))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, page, retry, originKey, sortBy])

  useEffect(() => {
    let live = true
    mapPoints(filters)
      .then((p) => live && setPoints(p))
      .catch(() => live && setPoints([]))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(() => {
    if (!openId) return setOpen(null)
    let live = true
    getListing(openId)
      .then((l) => live && setOpen(l))
      .catch(() => live && setOpen(null))
    return () => {
      live = false
    }
  }, [openId])

  // An open listing and the phone's filter sheet go onto history, so the back button closes them.
  const pushed = ((location.state as { pushed?: string[] } | null)?.pushed ?? []).filter((k) => params.has(k))
  // The router applies a URL change a moment later, so two quick taps would each start from the
  // same old URL and the second would undo the first. Always start from the address bar instead.
  const current = () => new URLSearchParams(window.location.search)
  const sheetUrl = useRef<string | null>(null)
  const setParam = (k: string, v: string | null) => {
    const p = current()
    if (v) p.set(k, v)
    else p.delete(k)
    setParams(p, { replace: true, state: location.state })
  }
  const push = (k: string, v: string) => {
    const p = current()
    p.set(k, v)
    setParams(p, { state: { pushed: [...pushed, k] } })
  }
  const pop = (k: string) => (pushed.at(-1) === k ? navigate(-1) : setParam(k, null))
  const update = (f: Filters) => {
    // Apply only what this tap changed on top of the latest filters.
    const now = current()
    const latest: Record<string, unknown> = { ...readFilters(now) }
    for (const k of Object.keys(f) as (keyof Filters)[]) {
      if (JSON.stringify(f[k]) !== JSON.stringify(filters[k])) latest[k] = f[k]
    }
    const p = writeFilters(latest as unknown as Filters, now)
    p.delete('id')
    if (p.has('filters')) {
      const kept = new URLSearchParams(p)
      kept.delete('filters')
      sheetUrl.current = kept.toString()
    }
    setParams(p, { replace: true, state: location.state })
  }
  // The list stays put underneath, so closing a listing comes back to the same spot in it.
  const select = (id: string) => (openId ? setParam('id', id) : push('id', id))
  const close = () => pop('id')
  const setSnap = (s: Snap) => setParam('view', s === 'full' ? 'list' : s === 'half' ? 'half' : null)
  const openFilters = (area: boolean) => {
    setFocusArea(area)
    sheetUrl.current = null
    push('filters', '1')
  }
  const closeFilters = () => pop('filters')
  // Going back closes the sheet but would also bring back the filters from before it opened.
  // Keep what was picked in the sheet instead: remember the last address it wrote.
  useEffect(() => {
    if (filtersOpen || sheetUrl.current == null) return
    const want = sheetUrl.current
    sheetUrl.current = null
    const now = current()
    now.delete('filters')
    if (now.toString() !== want) setParams(new URLSearchParams(want), { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtersOpen])
  const sheet = useSheetDrag(panel, snap, setSnap, () => setSnap(snap === 'peek' ? 'half' : snap === 'half' ? 'full' : 'peek'))

  const total = list.state === 'ok' ? list.data.total : null
  const count = total === null ? 'Searching…' : total === 1 ? '1 place' : `${total.toLocaleString('en-IN')} places`
  const card = open && openId ? open : null
  // Fold repeat posts of the same flat into one row; remember the others for the card.
  const groups = useMemo(() => (list.state === 'ok' ? groupRepeats(list.data.rows) : []), [list])
  const others = useMemo(() => {
    const m = new Map<string, Listing[]>()
    for (const g of groups) {
      const all = [g.main, ...g.repeats]
      for (const x of all) if (x.id) m.set(x.id, all.filter((y) => y !== x))
    }
    return m
  }, [groups])
  const nearby = useNearby(card)
  const [place, setPlace] = useState<Near | null>(null)
  useEffect(() => setPlace(null), [openId])
  const padding = isWide
    ? { left: PANEL_W + 24, right: card ? CARD_W + 24 : 0, top: 0, bottom: 0 }
    : { left: 0, right: 0, top: card ? 0 : 72, bottom: card ? Math.round((innerHeight - 64) * CARD_SHARE) : snap === 'peek' ? PEEK_PX : halfPx() }
  // "/" jumps to the area search, as on most search sites (not while typing somewhere).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return
      if (!isWide) return openFilters(true)
      const input = document.querySelector<HTMLInputElement>('.panel .area-pick input')
      if (!input) return
      e.preventDefault()
      input.focus()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })
  const download = () => downloadCsv(`kolkata-rentals-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(byScore(points, stats), stats))
  const extra = countExtra(filters)
  const anyFilter = !!(filters.kind || filters.max || filters.min || filters.area || extra)
  const clear = () => update({ ...EMPTY, sort: filters.sort })

  return (
    <div className="stage" data-sheet={snap} data-card={card ? 'open' : undefined} data-picking={picking ? '' : undefined}>
      <div className="stage__map">
        <Suspense fallback={<div className="map" aria-busy="true" aria-label="Loading map" />}>
          <MapView points={points} area={filters.area} focus={focus} selected={card} onSelect={select} theme={theme} padding={padding} nearby={nearby} place={place} onArea={(area) => update({ ...filters, area })} />
        </Suspense>
      </div>

      <nav className="float-nav" aria-label="Main">
        <NavLink to="/areas">Areas</NavLink>
        <NavLink to="/saved">{saved.length ? `Saved (${saved.length})` : 'Saved'}</NavLink>
        <NavLink to="/safety">Stay safe</NavLink>
        <button type="button" className="float-nav__btn" onClick={() => setGuide(true)}>
          Guide
        </button>
        <ThemeToggle />
      </nav>

      {!isWide && (
        <div className="searchbar" role="search">
          <button type="button" className="searchbar__field" onClick={() => openFilters(true)}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">
              <path d="M10.5 4a6.5 6.5 0 1 0 4.03 11.6l4.43 4.43 1.06-1.06-4.43-4.43A6.5 6.5 0 0 0 10.5 4Zm0 1.5a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z" />
            </svg>
            <span className="searchbar__text">
              <strong>{areaBySlug(filters.area)?.name ?? 'All of Kolkata'}</strong>
              <span>{summary(filters, extra)}</span>
            </span>
          </button>
          <button type="button" className="searchbar__filters" onClick={() => openFilters(false)} aria-label={anyFilter ? 'Filters, some on' : 'Filters'}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="currentColor">
              <path d="M3 6.25h10.1a2.75 2.75 0 0 1 5.3 0H21v1.5h-2.6a2.75 2.75 0 0 1-5.3 0H3v-1.5Zm12.75-.5a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5ZM3 16.25h2.6a2.75 2.75 0 0 1 5.3 0H21v1.5H10.9a2.75 2.75 0 0 1-5.3 0H3v-1.5Zm5.25-.5a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Z" />
            </svg>
            {anyFilter && <span className="searchbar__on" aria-hidden="true" />}
          </button>
        </div>
      )}

      <aside className="panel" aria-label="Search rentals" ref={panel}>
        {!isWide && (
          <div className="sheet-head" {...sheet}>
            <span className="grip" aria-hidden="true" />
            <div className="sheet-head__row">
              <span className="panel__count" aria-live="polite">
                {count}
                {!isLive && <span className="badge">Sample</span>}
              </span>
              <button type="button" className="link-btn" aria-expanded={snap !== 'peek'} onClick={() => setSnap(snap === 'peek' ? 'full' : 'peek')}>
                {snap === 'peek' ? 'Show list' : 'Show map'}
              </button>
            </div>
            <div className="quick-kinds" role="group" aria-label="Type of place">
              <button type="button" className="chip-btn" aria-pressed={!filters.kind} onClick={() => update({ ...filters, kind: null })}>
                Any
              </button>
              {QUICK_KINDS.map((k) => (
                <button key={k} type="button" className="chip-btn" aria-pressed={filters.kind === k} onClick={() => update({ ...filters, kind: filters.kind === k ? null : k })}>
                  {KINDS.find((x) => x.id === k)!.short}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="panel__scroll">
          {isWide && (
            <>
              <div className="panel__brand">
                <Link to="/" className="wordmark" aria-label="Kolkata Rent Finder, home">
                  Kolkata <b>Rent Finder</b>
                </Link>
              </div>
              <h1 className="panel__title">Find a place to rent.</h1>
              {!isLive && <p className="small muted panel__note">Preview: a saved sample of real listings.</p>}
              <Presets filters={filters} onPick={update} />
              <Finder filters={filters} onChange={update} />
              <MyPlacePicker />
              <div className="results-head">
                <h2 aria-live="polite">{count}</h2>
                {anyFilter && (
                  <button type="button" className="link-btn" onClick={clear}>
                    Clear filters
                  </button>
                )}
              </div>
              <Freshness points={points} />
            </>
          )}
          <div className="results-tools">
            <label className="sort">
              Sort by
              <select className="select" value={sortBy} onChange={(e) => update({ ...filters, sort: e.target.value as Sort })}>
                {(Object.keys(SORT_LABEL) as Sort[])
                  .filter((k) => k !== 'near')
                  .map((k) => (
                    <option key={k} value={k}>
                      {SORT_LABEL[k]}
                    </option>
                  ))}
                <option value="near" disabled={!origin}>
                  {origin ? `Shortest trip to ${origin.label}` : isWide ? 'Shortest trip to your place (set it above)' : 'Shortest trip to your place (set it in filters)'}
                </option>
              </select>
            </label>
            {!isWide && anyFilter && (
              <button type="button" className="link-btn" onClick={clear}>
                Clear filters
              </button>
            )}
          </div>
          {list.state === 'loading' && <RowsSkeleton />}
          {list.state === 'error' && (
            <div className="state" role="alert">
              <h3>Listings didn’t load</h3>
              <p>The connection dropped or the server is busy. Your filters are kept.</p>
              <button type="button" className="btn btn--primary" onClick={() => setRetry((n) => n + 1)}>
                Try again
              </button>
            </div>
          )}
          {list.state === 'ok' && list.data.rows.length === 0 && (
            <div className="state">
              <h3>Nothing matches yet</h3>
              <p>Try a higher budget or all areas. New listings arrive every few hours.</p>
              <button type="button" className="btn btn--primary" onClick={() => update(EMPTY)}>
                Clear filters
              </button>
            </div>
          )}
          {list.state === 'ok' && list.data.rows.length > 0 && (
            <>
              <ListingRows
                rows={groups.map((g) => g.main)}
                repeats={others}
                stats={stats}
                selected={openId}
                onSelect={(l) => l.id && select(l.id)}
                onFocus={isWide ? setFocus : undefined}
              />
              {list.data.rows.length < list.data.total && list.data.rows.length >= (page + 1) * PAGE && (
                <button type="button" className="btn btn--secondary btn--block" onClick={() => setPage((n) => n + 1)}>
                  Show more
                </button>
              )}
              {points.length > 0 && (
                <button type="button" className="link-btn results-csv" onClick={download}>
                  Download {points.length === 1 ? 'this place' : `these ${points.length.toLocaleString('en-IN')} places`} as a spreadsheet (CSV)
                </button>
              )}
            </>
          )}
          {!isWide && <Freshness points={points} />}
          <MethodNote onGuide={() => setGuide(true)} />
          <Portals kind={filters.kind} max={filters.max} area={filters.area} />
        </div>
      </aside>

      {filtersOpen && !isWide && (
        <FilterSheet count={count} anyFilter={anyFilter} onClose={closeFilters} onClear={clear}>
          <Presets filters={filters} onPick={update} />
          <Finder filters={filters} onChange={update} focusArea={focusArea} />
          <MyPlacePicker />
        </FilterSheet>
      )}

      <Guide open={guide} onClose={() => setGuide(false)} />

      {card && (
        <aside className="card-panel" aria-label="Listing details">
          <button type="button" className="icon-btn card-panel__close" onClick={close} aria-label="Close listing">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">
              <path d="m6.4 5.3 5.6 5.6 5.6-5.6 1.1 1.1-5.6 5.6 5.6 5.6-1.1 1.1-5.6-5.6-5.6 5.6-1.1-1.1 5.6-5.6-5.6-5.6 1.1-1.1Z" />
            </svg>
          </button>
          <div className="card-panel__scroll">
            <ListingDetail l={card} nearby={nearby} onPlace={setPlace} repeats={card.id ? others.get(card.id) : []} />
          </div>
        </aside>
      )}
    </div>
  )
}

/** The phone's filters, full screen, with the live result count on the button that closes it. */
function FilterSheet({ count, anyFilter, onClose, onClear, children }: { count: string; anyFilter: boolean; onClose: () => void; onClear: () => void; children: ReactNode }) {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close.current()
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
  // Rendered at the top of the page: inside the map stage it would sit under the tab bar.
  return createPortal(
    <div className="fsheet" role="dialog" aria-modal="true" aria-labelledby="fsheet-title">
      <header className="fsheet__head">
        <h2 id="fsheet-title">Filters</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close filters">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="currentColor">
            <path d="m6.4 5.3 5.6 5.6 5.6-5.6 1.1 1.1-5.6 5.6 5.6 5.6-1.1 1.1-5.6-5.6-5.6 5.6-1.1-1.1 5.6-5.6-5.6-5.6 1.1-1.1Z" />
          </svg>
        </button>
      </header>
      <div className="fsheet__body">{children}</div>
      <footer className="fsheet__foot">
        <button type="button" className="btn btn--secondary" onClick={onClear} disabled={!anyFilter}>
          Clear all
        </button>
        <button type="button" className="btn btn--primary" onClick={onClose}>
          {total(count)}
        </button>
      </footer>
    </div>,
    document.body,
  )
}

const total = (count: string) => (count === 'Searching…' ? 'Searching…' : `Show ${count}`)
