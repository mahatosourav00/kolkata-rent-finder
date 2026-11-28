import { useCallback, useEffect, useState } from 'react'
import {
  areaReviews,
  deleteReview,
  isLive,
  myReview,
  RELATIONS,
  reportReview,
  reviewSummary,
  saveReview,
  TOPICS,
  type AreaReview,
  type Topic,
  type TopicSummary,
} from '../lib/data'
import { RequireSignIn, useSession } from './SignIn'

const FEW = 3 // below this many ratings a topic is shown as "too few to say"

const blank = (slug: string): AreaReview => ({
  area_slug: slug, relation: 'live', tip: null,
  waterlogging: null, safety: null, power: null, water: null, transport: null, noise: null, network: null,
})

export function AreaReviews({ slug, name }: { slug: string; name: string }) {
  const [summary, setSummary] = useState<TopicSummary[] | null>(null)
  const [reviews, setReviews] = useState<AreaReview[] | null>(null)
  const [err, setErr] = useState('')
  const load = useCallback(() => {
    setErr('')
    Promise.all([reviewSummary(slug), areaReviews(slug)])
      .then(([s, r]) => {
        setSummary(s)
        setReviews(r)
      })
      .catch((e: Error) => setErr(e.message))
  }, [slug])
  useEffect(load, [load])

  if (!isLive)
    return (
      <p className="muted">
        Reviews from people who live in {name} turn on once the database is connected. Nothing here is made up: until real people write in, this stays empty.
      </p>
    )

  const total = reviews?.length ?? 0
  return (
    <div className="reviews">
      {err && <p className="form__error" role="alert">Reviews didn’t load. {err}</p>}
      {summary && summary.length > 0 && (
        <dl className="ratings">
          {TOPICS.map((t) => {
            const s = summary.find((x) => x.topic === t.id)
            if (!s) return null
            return (
              <div key={t.id} className="rating">
                <dt>{t.label}</dt>
                <dd>
                  {s.ratings < FEW ? (
                    <span className="muted small">Too few ratings to say ({s.ratings})</span>
                  ) : (
                    <>
                      <span className="rating__bar" aria-hidden="true">
                        <span style={{ width: `${(s.average / 5) * 100}%` }} />
                      </span>
                      <span className="rating__value">
                        {s.average.toFixed(1)} of 5 <span className="muted">from {s.ratings}</span>
                      </span>
                      <span className="rating__ends small muted">
                        1 is {t.low.toLowerCase()}, 5 is {t.high.toLowerCase()}
                      </span>
                    </>
                  )}
                </dd>
              </div>
            )
          })}
        </dl>
      )}
      {reviews && total === 0 && <p className="muted">No reviews for {name} yet. If you live or work here, yours would help the next person.</p>}
      {reviews && total > 0 && (
        <ul className="tips">
          {reviews
            .filter((r) => r.tip)
            .map((r) => (
              <ReviewItem key={r.id} r={r} />
            ))}
        </ul>
      )}
      <MyReview slug={slug} name={name} onSaved={load} />
    </div>
  )
}

function ReviewItem({ r }: { r: AreaReview }) {
  const session = useSession()
  const [state, setState] = useState<'idle' | 'open' | 'done' | 'error'>('idle')
  const rel = RELATIONS.find((x) => x.id === r.relation)?.label
  const when = r.created_at ? new Date(r.created_at).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : ''
  return (
    <li className="tip">
      <p className="tip__text">{r.tip}</p>
      <p className="small muted">
        {rel}, {when}
      </p>
      {session && state === 'idle' && (
        <button type="button" className="link-btn" onClick={() => setState('open')}>
          Report
        </button>
      )}
      {state === 'open' && (
        <div className="chips">
          {[
            ['false', 'Not true'],
            ['abusive', 'Abusive'],
            ['personal', 'Names a person'],
            ['spam', 'Spam'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="chip-btn"
              onClick={() =>
                reportReview(r.id!, id)
                  .then(() => setState('done'))
                  .catch(() => setState('error'))
              }
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {state === 'done' && <p className="small">Thanks. Reviews reported by three people are hidden until we check them.</p>}
      {state === 'error' && <p className="form__error small">The report didn’t send. Try again.</p>}
    </li>
  )
}

function MyReview({ slug, name, onSaved }: { slug: string; name: string; onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  if (!open)
    return (
      <p>
        <button type="button" className="btn btn--primary" onClick={() => setOpen(true)}>
          Review {name}
        </button>
      </p>
    )
  return (
    <div className="card review-form">
      <RequireSignIn why={`Sign in to review ${name}. One review per person keeps the ratings honest; your name is never shown.`}>
        {() => (
          <ReviewForm
            slug={slug}
            name={name}
            onDone={() => {
              setOpen(false)
              onSaved()
            }}
            onCancel={() => setOpen(false)}
          />
        )}
      </RequireSignIn>
    </div>
  )
}

function ReviewForm({ slug, name, onDone, onCancel }: { slug: string; name: string; onDone: () => void; onCancel: () => void }) {
  const [r, setR] = useState<AreaReview | null>(null)
  const [state, setState] = useState<'idle' | 'saving' | 'error'>('idle')
  const [err, setErr] = useState('')
  useEffect(() => {
    myReview(slug)
      .then((x) => setR(x ?? blank(slug)))
      .catch(() => setR(blank(slug)))
  }, [slug])
  if (!r) return <p className="muted">Loading…</p>

  const rated = TOPICS.some((t) => r[t.id] != null)
  const valid = rated || (r.tip?.trim().length ?? 0) >= 10
  const set = (k: Topic, v: number | null) => setR({ ...r, [k]: v })

  return (
    <form
      className="form"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!valid) return
        setState('saving')
        try {
          await saveReview({ ...r, tip: r.tip?.trim() || null })
          onDone()
        } catch (x) {
          setErr((x as Error).message)
          setState('error')
        }
      }}
    >
      <h3>{r.id ? `Your review of ${name}` : `Review ${name}`}</h3>
      <label className="label">
        How do you know {name}?
        <select className="select" value={r.relation} onChange={(e) => setR({ ...r, relation: e.target.value as AreaReview['relation'] })}>
          {RELATIONS.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
      </label>
      <p className="small muted">Rate only what you know; skip the rest. 5 is always the good end.</p>
      {TOPICS.map((t) => (
        <fieldset key={t.id} className="group">
          <legend>{t.label}</legend>
          <div className="scale">
            <span className="small muted">{t.low}</span>
            <div className="chips">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" className="chip-btn chip-btn--num" aria-pressed={r[t.id] === n} onClick={() => set(t.id, r[t.id] === n ? null : n)}>
                  {n}
                </button>
              ))}
            </div>
            <span className="small muted">{t.high}</span>
          </div>
        </fieldset>
      ))}
      <label className="label">
        A tip for someone moving here (optional)
        <textarea
          className="textarea"
          maxLength={400}
          value={r.tip ?? ''}
          placeholder="For example: the lanes behind the bazaar flood in July; the 3C bus runs till 10 pm."
          onChange={(e) => setR({ ...r, tip: e.target.value })}
        />
        <span className="helper">Please don’t name or describe a person, landlord or broker. {400 - (r.tip?.length ?? 0)} characters left.</span>
      </label>
      {state === 'error' && <p className="form__error" role="alert">{err}</p>}
      <div className="actions">
        <button type="submit" className="btn btn--primary" disabled={!valid || state === 'saving'} aria-busy={state === 'saving'}>
          {state === 'saving' ? 'Saving…' : r.id ? 'Save changes' : 'Post review'}
        </button>
        <button type="button" className="btn btn--secondary" onClick={onCancel}>
          Cancel
        </button>
        {r.id && (
          <button
            type="button"
            className="link-btn"
            onClick={() => confirm('Delete your review of this area?') && deleteReview(r.id!).then(onDone)}
          >
            Delete my review
          </button>
        )}
      </div>
      {!valid && <p className="small muted">Give at least one rating or a tip of 10 characters or more.</p>}
    </form>
  )
}
