import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { placeLine } from '../components/ListingRows'
import { RequireSignIn } from '../components/SignIn'
import { PhotoPicker } from '../components/PhotoPicker'
import { deleteListing, myListings, signOut, updateListing } from '../lib/data'
import { MAX_PHOTOS, photoUrl, removeListingPhotos, removePhoto, uploadPhotos, type Shrunk } from '../lib/photos'
import { kindLabel, rupees, type Listing } from '../lib/types'

export function MinePage() {
  return (
    <div className="container page">
      <h1>My posts</h1>
      <RequireSignIn why="Sign in to see, renew or remove the rooms and links you’ve posted.">
        {(s) => <MyList email={s.user.email ?? ''} />}
      </RequireSignIn>
    </div>
  )
}

function status(l: Listing) {
  if (l.status === 'hidden') return 'Hidden after reports'
  if (l.status === 'taken') return 'Marked as taken'
  if (l.expires_at && new Date(l.expires_at) < new Date()) return 'Expired'
  const days = l.expires_at ? Math.ceil((new Date(l.expires_at).getTime() - Date.now()) / 86_400_000) : null
  return days ? `Live, ${days} days left` : 'Live'
}

function MyList({ email }: { email: string }) {
  const [rows, setRows] = useState<Listing[] | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)

  const load = useCallback(() => {
    myListings().then(setRows).catch((e: Error) => setErr(e.message))
  }, [])
  useEffect(load, [load])

  async function act(id: string, fn: () => Promise<void>) {
    setBusy(id)
    try {
      await fn()
      load()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(null)
      setConfirming(null)
    }
  }

  return (
    <>
      <p className="muted">
        Signed in as {email}.{' '}
        <button type="button" className="btn btn--secondary" onClick={() => signOut()}>
          Sign out
        </button>
      </p>
      {err && <p className="form__error" role="alert">{err}</p>}
      {rows === null && !err && <p className="muted">Loading your posts…</p>}
      {rows?.length === 0 && (
        <div className="state">
          <h3>You haven’t posted anything</h3>
          <p>Have a room to let, or need a flatmate? Posting is free.</p>
          <Link className="btn btn--primary" to="/post">
            Post a room
          </Link>
        </div>
      )}
      {rows && rows.length > 0 && (
        <ul className="rows">
          {rows.map((l) => (
            <li className="row" key={l.id}>
              <div className="row__main" style={{ display: 'grid', gap: 'var(--space-xs)', paddingBlock: 'var(--space-md)' }}>
                <span className="row__top">
                  <span className="row__rent">{rupees(l.rent)}</span>
                  <span className="row__src">{status(l)}</span>
                </span>
                <Link className="row__title" to={`/l/${l.id}`}>
                  {kindLabel(l.kind)} in {placeLine(l)}
                </Link>
                <div className="actions">
                  {l.status === 'active' && (
                    <button type="button" className="btn btn--secondary" disabled={busy === l.id} onClick={() => act(l.id!, () => updateListing(l.id!, { status: 'taken' }))}>
                      Mark as taken
                    </button>
                  )}
                  {l.status !== 'hidden' && (
                    <button
                      type="button"
                      className="btn btn--secondary"
                      disabled={busy === l.id}
                      onClick={() => act(l.id!, () => updateListing(l.id!, { status: 'active', expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString() }))}
                    >
                      Renew for 30 days
                    </button>
                  )}
                  {confirming === l.id ? (
                    <>
                      <span>Delete for good?</span>
                      <button
                        type="button"
                        className="btn btn--secondary"
                        disabled={busy === l.id}
                        onClick={() =>
                          act(l.id!, async () => {
                            await removeListingPhotos(l.listing_photos)
                            await deleteListing(l.id!)
                          })
                        }
                      >
                        Yes, delete
                      </button>
                      <button type="button" className="btn btn--secondary" onClick={() => setConfirming(null)}>
                        Keep it
                      </button>
                    </>
                  ) : (
                    <button type="button" className="btn btn--secondary" onClick={() => setConfirming(l.id!)}>
                      Delete
                    </button>
                  )}
                </div>
                {l.source === 'community' && <ManagePhotos l={l} onChanged={load} />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function ManagePhotos({ l, onChanged }: { l: Listing; onChanged: () => void }) {
  const saved = [...(l.listing_photos ?? [])].sort((a, b) => a.position - b.position)
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<Shrunk[]>([])
  const [state, setState] = useState<'idle' | 'busy' | 'error'>('idle')
  const [msg, setMsg] = useState('')

  const run = async (fn: () => Promise<void>) => {
    setState('busy')
    try {
      await fn()
      setState('idle')
      onChanged()
    } catch (e) {
      setMsg((e as Error).message)
      setState('error')
    }
  }

  if (!open)
    return (
      <p>
        <button type="button" className="link-btn" onClick={() => setOpen(true)}>
          {saved.length ? `Photos (${saved.length} of ${MAX_PHOTOS})` : 'Add photos'}
        </button>
      </p>
    )
  return (
    <div className="manage-photos">
      {saved.length > 0 && (
        <ul className="thumbs">
          {saved.map((p, i) => (
            <li key={p.path} className="thumb">
              <img src={photoUrl(p.path)} alt={`Photo ${i + 1}`} width={p.width} height={p.height} loading="lazy" />
              <button type="button" className="thumb__remove" aria-label={`Delete photo ${i + 1}`} disabled={state === 'busy'} onClick={() => run(() => removePhoto(p))}>
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="currentColor">
                  <path d="m6.4 5.3 5.6 5.6 5.6-5.6 1.1 1.1-5.6 5.6 5.6 5.6-1.1 1.1-5.6-5.6-5.6 5.6-1.1-1.1 5.6-5.6-5.6-5.6 1.1-1.1Z" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      <PhotoPicker value={picked} onChange={setPicked} already={saved.length} />
      <div className="actions">
        {picked.length > 0 && (
          <button
            type="button"
            className="btn btn--primary"
            disabled={state === 'busy'}
            aria-busy={state === 'busy'}
            onClick={() =>
              run(async () => {
                const next = saved.length ? Math.max(...saved.map((p) => p.position)) + 1 : 0
                await uploadPhotos(l.id!, picked, next)
                picked.forEach((p) => URL.revokeObjectURL(p.url))
                setPicked([])
              })
            }
          >
            {state === 'busy' ? 'Uploading…' : `Upload ${picked.length} photo${picked.length === 1 ? '' : 's'}`}
          </button>
        )}
        <button type="button" className="link-btn" onClick={() => setOpen(false)}>
          Done
        </button>
      </div>
      {state === 'error' && <p className="form__error small" role="alert">{msg}</p>}
    </div>
  )
}
