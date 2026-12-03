import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { TravelMode } from './TravelMode'
import {
  expandShortLink,
  inCity,
  isShortMapLink,
  parseLocation,
  searchLocal,
  searchWider,
  setMyPlace,
  setPicking,
  useMyPlace,
  type PlaceHit,
} from '../lib/myplace'

const PRIVACY = 'Saved on this phone. To work out trip times, only the map point is sent to our route service (OpenRouteService).'

/** Set the office or college that distances are measured from. Stays on this phone only. */
export function MyPlacePicker() {
  const place = useMyPlace()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<PlaceHit[]>([])
  const [state, setState] = useState<'idle' | 'busy' | 'none' | 'error'>('idle')
  const [msg, setMsg] = useState('')
  const [pinLabel, setPinLabel] = useState('My place')
  const navigate = useNavigate()
  const { pathname } = useLocation()
  // A pasted link or "22.57, 88.36" is a point, not a search.
  const pinned = useMemo(() => parseLocation(q), [q])
  const short = useMemo(() => isShortMapLink(q), [q])

  useEffect(() => {
    if (!open) return
    if (pinned || short) {
      setHits([])
      setState('idle')
      return
    }
    let live = true
    const t = setTimeout(() => {
      searchLocal(q).then((h) => {
        if (!live) return
        setHits(h)
        setState(q.trim().length >= 2 && h.length === 0 ? 'none' : 'idle')
      })
    }, 150)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [q, open, pinned, short])

  const pick = (h: { label: string; lat: number; lng: number }) => {
    setMyPlace({ label: h.label, lat: h.lat, lng: h.lng })
    setOpen(false)
    setQ('')
    setHits([])
  }

  const [expanding, setExpanding] = useState(false)
  const [expandedMsg, setExpandedMsg] = useState('')
  // A short Google link can only be opened by our route service (the browser is not allowed to).
  useEffect(() => {
    setExpandedMsg('')
    if (!short) return
    let live = true
    setExpanding(true)
    expandShortLink(q.trim())
      .then((url) => {
        if (!live) return
        if (url && parseLocation(url)) setQ(url)
        else setExpandedMsg('We couldn’t read that link. Open it, then copy the full address from the browser bar and paste that.')
      })
      .finally(() => live && setExpanding(false))
    return () => {
      live = false
    }
  }, [short, q])

  const confirmPin = () => {
    if (!pinned) return
    pick({ label: pinLabel.trim() || 'My place', ...pinned })
    setPinLabel('My place')
  }

  /** Close the sheet and let the map take over; the map page is the home page. */
  const onMap = () => {
    setOpen(false)
    setQ('')
    setPicking(true)
    if (pathname !== '/') navigate('/')
  }

  const wider = async () => {
    setState('busy')
    try {
      const h = await searchWider(q)
      setHits(h)
      setState(h.length ? 'idle' : 'none')
    } catch (e) {
      setMsg((e as Error).message)
      setState('error')
    }
  }

  const here = () => {
    if (!navigator.geolocation) {
      setMsg('This browser can’t share your location.')
      setState('error')
      return
    }
    setState('busy')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setState('idle')
        pick({ label: 'Where I was', lat: pos.coords.latitude, lng: pos.coords.longitude })
      },
      () => {
        setMsg('Location was blocked or unavailable. Search by name instead.')
        setState('error')
      },
      { enableHighAccuracy: false, timeout: 10000 },
    )
  }

  if (!open)
    return (
      <div className="myplace">
        <span className="myplace__label">Distances from</span>
        {place ? (
          <>
            <span className="myplace__row">
              <strong>{place.label}</strong>
              <button type="button" className="link-btn" onClick={() => setOpen(true)}>
                Change
              </button>
              <button type="button" className="link-btn" onClick={() => setMyPlace(null)}>
                Remove
              </button>
            </span>
            <TravelMode />
            <p className="small muted">{PRIVACY}</p>
          </>
        ) : (
          <button type="button" className="btn btn--secondary btn--block" onClick={() => setOpen(true)}>
            Set your office or college
          </button>
        )}
      </div>
    )

  return (
    <div className="myplace myplace--open">
      <label className="label">
        Your office, college or any place you go daily
        <input
          className="input"
          type="search"
          value={q}
          autoFocus
          placeholder="Name, address, or paste a Google Maps link"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
        />
      </label>
      {pinned && inCity(pinned.lat, pinned.lng) && (
        <div className="myplace__pinned">
          <strong>Pinned location</strong>
          <label className="label">
            Name it
            <input
              className="input"
              value={pinLabel}
              maxLength={60}
              onChange={(e) => setPinLabel(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && confirmPin()}
            />
          </label>
          <button type="button" className="btn" onClick={confirmPin}>
            Use this location
          </button>
        </div>
      )}
      {pinned && !inCity(pinned.lat, pinned.lng) && <p className="form__error small">That point is outside Kolkata, so we can’t use it here.</p>}
      {short && (expandedMsg ? <p className="small muted">{expandedMsg}</p> : expanding && <p className="small muted">Opening the link…</p>)}
      {hits.length > 0 && (
        <ul className="hits" aria-label="Matching places">
          {hits.map((h) => (
            <li key={`${h.kind}|${h.label}|${h.lat}`}>
              <button type="button" className="hit" onClick={() => pick(h)}>
                <span className="hit__name">{h.label}</span>
                <span className="hit__kind">{h.kind}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {state === 'none' && <p className="small muted">Nothing on our list matches.</p>}
      <p className="small muted">Can’t find it? Paste its Google Maps link, or pick it on the map.</p>
      {state === 'error' && <p className="form__error small">{msg}</p>}
      <div className="actions">
        <button type="button" className="btn btn--secondary" onClick={onMap}>
          Pick on the map
        </button>
        {q.trim().length >= 3 && !pinned && !short && (
          <button type="button" className="btn btn--secondary" onClick={wider} disabled={state === 'busy'} aria-busy={state === 'busy'}>
            {state === 'busy' ? 'Searching…' : 'Search all addresses'}
          </button>
        )}
        <button type="button" className="btn btn--secondary" onClick={here} disabled={state === 'busy'}>
          Use where I am now
        </button>
        <button type="button" className="link-btn" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      <p className="small muted">{PRIVACY} Address search uses OpenStreetMap.</p>
    </div>
  )
}
