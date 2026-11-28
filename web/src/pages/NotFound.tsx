import { Link } from 'react-router-dom'

export function NotFound() {
  return (
    <div className="container page">
      <div className="state">
        <h1>This page doesn’t exist</h1>
        <p>The link may be old or mistyped.</p>
        <Link className="btn btn--primary" to="/">
          Search rentals
        </Link>
      </div>
    </div>
  )
}
