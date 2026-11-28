import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { placeLine } from '../components/ListingRows'
import { RequireSignIn } from '../components/SignIn'
import { deleteListing, deleteReview, hiddenListings, hiddenReviews, isAdmin, setReviewStatus, updateListing, type AreaReview } from '../lib/data'
import { areaName } from '../lib/areas'
import { removeListingPhotos } from '../lib/photos'
import { kindLabel, rupees, SOURCE_LABEL, type Listing } from '../lib/types'

export function AdminPage() {
  return (
    <div className="container page">
      <h1>Reported listings</h1>
      <RequireSignIn why="Admins only.">
        {() => (
          <>
            <Queue />
            <h2>Reported reviews</h2>
            <ReviewQueue />
          </>
        )}
      </RequireSignIn>
    </div>
  )
}

function Queue() {
  const [admin, setAdmin] = useState<boolean | null>(null)
  const [rows, setRows] = useState<Listing[] | null>(null)
  const [err, setErr] = useState('')
  const load = useCallback(() => {
    hiddenListings().then(setRows).catch((e: Error) => setErr(e.message))
  }, [])
  useEffect(() => {
    isAdmin().then((a) => {
      setAdmin(a)
      if (a) load()
    })
  }, [load])

  if (admin === null) return <p className="muted">Checking access…</p>
  if (!admin) return <p>This page is for admins. Add your user id to the admins table in Supabase to get access.</p>
  if (err) return <p className="form__error" role="alert">{err}</p>
  if (!rows) return <p className="muted">Loading…</p>
  if (rows.length === 0) return <p>No hidden listings. Three reports on a listing hide it and it shows here.</p>

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th scope="col">Listing</th>
            <th scope="col" className="num">Reports</th>
            <th scope="col">Action</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((l) => (
            <tr key={l.id}>
              <td>
                <Link to={`/l/${l.id}`}>
                  {rupees(l.rent)}, {kindLabel(l.kind)} in {placeLine(l)}
                </Link>
                <div className="small muted">{SOURCE_LABEL[l.source]}</div>
              </td>
              <td className="num">{l.report_count}</td>
              <td>
                <div className="actions">
                  <button type="button" className="btn btn--secondary" onClick={() => updateListing(l.id!, { status: 'active' }).then(load)}>
                    Restore
                  </button>
                  <button type="button" className="btn btn--secondary" onClick={() => removeListingPhotos(l.listing_photos).then(() => deleteListing(l.id!)).then(load)}>
                    Delete
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ReviewQueue() {
  const [rows, setRows] = useState<(AreaReview & { report_count: number })[] | null>(null)
  const [err, setErr] = useState('')
  const load = useCallback(() => {
    isAdmin().then((a) => (a ? hiddenReviews().then(setRows).catch((e: Error) => setErr(e.message)) : setRows([])))
  }, [])
  useEffect(load, [load])
  if (err) return <p className="form__error" role="alert">{err}</p>
  if (!rows) return <p className="muted">Loading…</p>
  if (rows.length === 0) return <p>No hidden reviews.</p>
  return (
    <ul className="tips">
      {rows.map((r) => (
        <li key={r.id} className="tip">
          <p className="tip__text">{r.tip ?? 'Ratings only, no tip.'}</p>
          <p className="small muted">
            {areaName(r.area_slug) ?? r.area_slug}, {r.report_count} reports
          </p>
          <div className="actions">
            <button type="button" className="btn btn--secondary" onClick={() => setReviewStatus(r.id!, 'active').then(load)}>
              Restore
            </button>
            <button type="button" className="btn btn--secondary" onClick={() => deleteReview(r.id!).then(load)}>
              Delete
            </button>
          </div>
        </li>
      ))}
    </ul>
  )
}
