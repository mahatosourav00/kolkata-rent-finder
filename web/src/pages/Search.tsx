import { lazy, Suspense, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Link, NavLink, useSearchParams } from 'react-router-dom'
import { EMPTY, Finder } from '../components/Finder'
import { ListingDetail } from '../components/ListingDetail'
import { ListingRows, RowsSkeleton } from '../components/ListingRows'
import { MyPlacePicker } from '../components/MyPlacePicker'
import { useNearby } from '../components/Nearby'
import { Portals } from '../components/Portals'
import { ThemeToggle } from '../components/ThemeToggle'
import { getListing, isLive, mapPoints, PAGE, searchListings } from '../lib/data'
import { countExtra, readFilters, writeFilters, type Filters, type Sort } from '../lib/filters'
import { useTheme } from '../lib/theme'
import { groupRepeats, useRentStats } from '../lib/insights'
import { useMyPlace } from '../lib/myplace'
import { useSaved } from '../lib/saved'
import type { Near } from '../lib/places'
import type { Listing } from '../lib/types'

// MapLibre is large; load it after the panel so the search is usable first.
const MapView = lazy(() => import('../components/MapView').then((m) => ({ default: m.MapView })))
const wide = matchMedia('(min-width: 60rem)')
const useWide = () => useSyncExternalStore((cb) => (wide.addEventListener('change', cb), () => wide.removeEventListener('change', cb)), () => wide.matches)

type Load<T> = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ok'; data: T }

const PANEL_W = 400 // matches --panel-w
const CARD_W = 420 // matches --card-w
const PEEK = 292 // matches --sheet-peek (capped at 42% of the screen)

export function SearchPage() {
  const [params, setParams] = useSearchParams()
  const filters = useMemo(() => readFilters(params), [params])
  const sheetOpen = params.get('view') === 'list'
  const openId = params.get('id')
  const isWide = useWide()
  const theme = useTheme()
  const [page, setPage] = useState(0)
  const [list, setList] = useState<Load<{ rows: Listing[]; total: number }>>({ state: 'loading' })
  const [points, setPoints] = useState<Listing[]>([])
  const [retry, setRetry] = useState(0)
  const [focus, setFocus] = useState<Listing | null>(null)
  const [open, setOpen] = useState<Listing | null>(null)
  const key = writeFilters(filters).toString()
  const origin = useMyPlace()
  const saved = useSaved()
  const stats = useRentStats()
  // Closest-first needs a place; without one fall back to newest.
  const sortBy: Sort = filters.sort === 'near' && !origin ? 'new' : filters.sort
  const originKey = sortBy === 'near' && origin ? `${origin.lat},${origin.lng}` : ''

  useEffect(() => setPage(0), [key])

  useEffect(() => {
    let live = true
    if (page === 0) setList({ state: 'loading' })
    searchListings({ ...filters, sort: sortBy }, page, sortBy === 'near' ? origin : null)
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

  const setParam = (k: string, v: string | null) => {
    const p = new URLSearchParams(params)
    if (v) p.set(k, v)
    else p.delete(k)
    setParams(p, { replace: k !== 'id' })
  }
  const update = (f: Filters) => {
    const p = writeFilters(f, params)
    p.delete('id')
    setParams(p, { replace: true })
  }
  // Opening a listing drops the phone's list sheet so the map can show where it is.
  const select = (id: string) => {
    const p = new URLSearchParams(params)
    p.set('id', id)
    p.delete('view')
    setParams(p)
  }
  const close = () => setParam('id', null)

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
    : { left: 0, right: 0, top: 0, bottom: card ? Math.round((innerHeight - 64) * 0.6) : Math.min(PEEK, Math.round(innerHeight * 0.42)) }
  const anyFilter = !!(filters.kind || filters.max || filters.area || countExtra(filters))

  return (
    <div className="stage" data-sheet={sheetOpen ? 'open' : 'peek'} data-card={card ? 'open' : undefined}>
      <div className="stage__map">
        <Suspense fallback={<div className="map" aria-busy="true" aria-label="Loading map" />}>
          <MapView points={points} area={filters.area} focus={focus} selected={card} onSelect={select} theme={theme} padding={padding} nearby={nearby} place={place} />
        </Suspense>
      </div>

      <nav className="float-nav" aria-label="Main">
        <NavLink to="/areas">Areas</NavLink>
        <NavLink to="/saved">{saved.length ? `Saved (${saved.length})` : 'Saved'}</NavLink>
        <NavLink to="/post">Post a room</NavLink>
        <NavLink to="/mine">My posts</NavLink>
        <NavLink to="/safety">Stay safe</NavLink>
        <ThemeToggle />
      </nav>
      <div className="float-theme">
        <ThemeToggle className="icon-btn icon-btn--float" />
      </div>

      <aside className="panel" aria-label="Search rentals">
        <button type="button" className="panel__handle" aria-expanded={sheetOpen} onClick={() => setParam('view', sheetOpen ? null : 'list')}>
          <span className="grip" aria-hidden="true" />
          <span className="panel__count">{count}</span>
          <span className="panel__flip">{sheetOpen ? 'Show map' : 'Show list'}</span>
        </button>
        <div className="panel__scroll">
          <div className="panel__brand">
            <Link to="/" className="wordmark" aria-label="Kolkata Rent Finder, home">
              Kolkata <b>Rent Finder</b>
            </Link>
          </div>
          <h1 className="panel__title">Find a place to rent.</h1>
          {!isLive && <p className="small muted panel__note">Preview: a saved sample of real listings. Posting turns on once the database is connected.</p>}
          <Finder filters={filters} onChange={update} />
          <MyPlacePicker />

          <div className="results-head">
            <h2 aria-live="polite">{count}</h2>
            {anyFilter && (
              <button type="button" className="link-btn" onClick={() => update({ ...EMPTY, sort: filters.sort })}>
                Clear filters
              </button>
            )}
          </div>
          <label className="sort">
            Sort by
            <select className="select" value={sortBy} onChange={(e) => update({ ...filters, sort: e.target.value as Sort })}>
              <option value="new">Newest first</option>
              <option value="cheap">Lowest rent first</option>
              <option value="near" disabled={!origin}>
                {origin ? `Closest to ${origin.label}` : 'Closest to your place (set it above)'}
              </option>
            </select>
          </label>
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
            </>
          )}
          <Portals kind={filters.kind} max={filters.max} area={filters.area} />
          <p className="small muted">
            Found a room on Facebook or WhatsApp? <Link to="/post?mode=link">Add the link</Link> so others can see it too.{' '}
            <Link to="/about">Where listings come from</Link>.
          </p>
        </div>
      </aside>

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
