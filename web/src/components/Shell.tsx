import { useEffect } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { isLive } from '../lib/data'
import { useThemeColor } from '../lib/theme'
import { ThemeToggle } from './ThemeToggle'

const LINKS = [
  { to: '/', label: 'Search', icon: 'M10.5 4a6.5 6.5 0 1 0 4.03 11.6l4.43 4.43 1.06-1.06-4.43-4.43A6.5 6.5 0 0 0 10.5 4Zm0 1.5a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z' },
  { to: '/areas', label: 'Areas', icon: 'M12 3a6 6 0 0 0-6 6c0 4.5 6 12 6 12s6-7.5 6-12a6 6 0 0 0-6-6Zm0 1.5A4.5 4.5 0 0 1 16.5 9c0 2.9-3.3 7.7-4.5 9.4C10.8 16.7 7.5 11.9 7.5 9A4.5 4.5 0 0 1 12 4.5Zm0 2.25a2.25 2.25 0 1 0 0 4.5 2.25 2.25 0 0 0 0-4.5Z' },
  { to: '/saved', label: 'Saved', icon: 'M12 20.3 10.6 19C5.6 14.5 2.5 11.7 2.5 8.3A4.8 4.8 0 0 1 7.3 3.5c1.7 0 3.3.8 4.7 2.1 1.4-1.3 3-2.1 4.7-2.1a4.8 4.8 0 0 1 4.8 4.8c0 3.4-3.1 6.2-8.1 10.7L12 20.3Zm0-2 .5-.5c4.7-4.2 7.5-6.8 7.5-9.5A3.3 3.3 0 0 0 16.7 5c-1.4 0-2.7.8-3.4 2h-2.6C10 5.8 8.7 5 7.3 5A3.3 3.3 0 0 0 4 8.3c0 2.7 2.8 5.3 7.5 9.5l.5.5Z' },
  { to: '/post', label: 'Post a room', icon: 'M11.25 4h1.5v7.25H20v1.5h-7.25V20h-1.5v-7.25H4v-1.5h7.25V4Z' },
  { to: '/mine', label: 'My posts', icon: 'M5 5h14v1.5H5V5Zm0 6.25h14v1.5H5v-1.5Zm0 6.25h9v1.5H5v-1.5Z' },
]

export function Shell() {
  const { pathname } = useLocation()
  const onMap = pathname === '/'
  useThemeColor()
  useEffect(() => {
    // braces matter: newer browsers return a Promise from scrollTo, which React would treat as a cleanup
    window.scrollTo(0, 0)
  }, [pathname])

  return (
    <>
      {!onMap && (
      <>
      <header className="bar">
        <div className="container bar__inner">
          <Link to="/" className="wordmark" aria-label="Kolkata Rent Finder, home">
            Kolkata <b>Rent Finder</b>
          </Link>
          <nav className="bar__links" aria-label="Main">
            {LINKS.map((l) => (
              <NavLink key={l.to} to={l.to} end={l.to === '/'}>
                {l.label}
              </NavLink>
            ))}
            <NavLink to="/safety">Stay safe</NavLink>
          </nav>
          <ThemeToggle />
        </div>
      </header>
      {!isLive && (
        <p className="notice">
          <span className="container" style={{ display: 'block' }}>
            Preview mode: showing a saved sample of real listings. Posting turns on once the database is connected.
          </span>
        </p>
      )}
      </>
      )}
      <main>
        <Outlet />
      </main>
      {!onMap && (
        <footer className="container foot">
          <Link to="/safety">Avoid rental scams</Link>
          <Link to="/about">Where listings come from</Link>
          <span>Facts only; every listing links to its source.</span>
        </footer>
      )}
      <nav className="tabs" aria-label="Main">
        {LINKS.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.to === '/'}>
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
              <path d={l.icon} />
            </svg>
            {l.label === 'Post a room' ? 'Post' : l.label}
          </NavLink>
        ))}
      </nav>
    </>
  )
}
