import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ListingDetail } from '../components/ListingDetail'
import { useNearby } from '../components/Nearby'
import { Portals } from '../components/Portals'
import { getListing } from '../lib/data'
import type { Listing } from '../lib/types'

export function ListingPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [l, setL] = useState<Listing | null | undefined>(undefined)
  const [err, setErr] = useState('')
  const nearby = useNearby(l ?? null)

  useEffect(() => {
    getListing(id!).then(setL).catch((e: Error) => setErr(e.message))
  }, [id])

  if (err)
    return (
      <div className="container page">
        <div className="state" role="alert">
          <h3>This listing didn’t load</h3>
          <p>{err}</p>
          <button type="button" className="btn btn--primary" onClick={() => location.reload()}>
            Try again
          </button>
        </div>
      </div>
    )
  if (l === undefined) return <div className="container page"><p className="muted">Loading…</p></div>
  if (l === null)
    return (
      <div className="container page">
        <div className="state">
          <h3>This listing is gone</h3>
          <p>It was rented out, expired or removed.</p>
          <Link className="btn btn--primary" to="/">
            Back to search
          </Link>
        </div>
      </div>
    )

  return (
    <div className="container page page--narrow">
      <p>
        <button type="button" className="link-btn" onClick={() => (history.length > 1 ? navigate(-1) : navigate('/'))}>
          Back to results
        </button>
      </p>
      <div className="card">
        <ListingDetail l={l} headingLevel={1} nearby={nearby} />
      </div>
      <p>
        <Link className="btn btn--secondary" to={`/?area=${l.area_slug ?? ''}&id=${l.id}`}>
          See it on the map
        </Link>
      </p>
      <Portals kind={l.kind} area={l.area_slug} title="Similar searches on other sites" />
    </div>
  )
}
