import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { RequireSignIn } from '../components/SignIn'
import { AREAS, areaBySlug, ZONES } from '../lib/areas'
import { PhotoPicker } from '../components/PhotoPicker'
import { createPost, type NewPost } from '../lib/data'
import { uploadPhotos, type Shrunk } from '../lib/photos'
import { firstUrl, parseFreeText, sourceForUrl } from '../lib/parse'
import { KINDS, kindLabel, type Kind } from '../lib/types'

export interface Prefill {
  url?: string | null
  text?: string | null
}

type Mode = 'room' | 'link'
type Errors = Partial<Record<'kind' | 'rent' | 'area' | 'url' | 'contact', string>>

export function PostPage() {
  const [params] = useSearchParams()
  const mode: Mode = params.get('mode') === 'link' ? 'link' : 'room'
  return <PostScreen mode={mode} />
}

export function PostScreen({ mode, prefill }: { mode: Mode; prefill?: Prefill }) {
  return (
    <div className="container page">
      <div>
        <h1>{mode === 'link' ? 'Add a listing you found' : 'Post a room or flat'}</h1>
        <p className="lead muted">
          {mode === 'link'
            ? 'Paste a link from Facebook, WhatsApp or any site. It shows here for 30 days and links back to the original.'
            : 'Free, for owners and tenants. Your post shows for 30 days; renew or mark it taken any time.'}
        </p>
      </div>
      <p>
        {mode === 'link' ? <Link to="/post">Posting your own room instead?</Link> : <Link to="/post?mode=link">Found a listing elsewhere? Add the link</Link>}
      </p>
      {mode === 'link' && (
        <p>
          <Link to="/post/many">Have lots of Facebook posts? Add many at once</Link>
        </p>
      )}
      <RequireSignIn why="Sign in so you can edit or remove your post later. We never show your email.">
        {() => <PostForm mode={mode} prefill={prefill} />}
      </RequireSignIn>
    </div>
  )
}

function PostForm({ mode, prefill }: { mode: Mode; prefill?: Prefill }) {
  const navigate = useNavigate()
  const parsed = prefill?.text ? parseFreeText(prefill.text) : null
  const [kind, setKind] = useState<Kind | ''>(parsed?.kind ?? '')
  const [rent, setRent] = useState(parsed?.rent ? String(parsed.rent) : '')
  const [deposit, setDeposit] = useState(parsed?.deposit ? String(parsed.deposit) : '')
  const [area, setArea] = useState(parsed?.area_slug ?? '')
  const [locality, setLocality] = useState('')
  const [url, setUrl] = useState(prefill?.url ?? '')
  const [furnishing, setFurnishing] = useState<NewPost['furnishing'] | ''>(parsed?.furnishing ?? '')
  const [gender, setGender] = useState<NewPost['gender'] | ''>(parsed?.gender ?? '')
  const [poster, setPoster] = useState<NewPost['poster_kind']>(mode === 'link' ? null : 'owner')
  const [food, setFood] = useState(false)
  const [from, setFrom] = useState('')
  const [notes, setNotes] = useState(mode === 'room' ? '' : '')
  const [contact, setContact] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const [state, setState] = useState<'idle' | 'busy' | 'error'>('idle')
  const [serverError, setServerError] = useState('')
  const [photos, setPhotos] = useState<Shrunk[]>([])
  const [photoFail, setPhotoFail] = useState<{ id: string; message: string } | null>(null)

  function validate(): Errors {
    const e: Errors = {}
    if (!kind) e.kind = 'Pick what kind of place it is.'
    const r = Number(rent)
    if (!r || r < 500 || r > 500000) e.rent = 'Enter the monthly rent in rupees, for example 8500.'
    if (!area) e.area = 'Pick the nearest area.'
    if (mode === 'link') {
      try {
        if (!/^https?:$/.test(new URL(url).protocol)) throw new Error()
      } catch {
        e.url = 'Paste the full link, starting with https://'
      }
    }
    if (mode === 'room' && contact && !/^[+\d][\d\s-]{7,15}$/.test(contact.trim())) e.contact = 'Enter a 10-digit mobile number.'
    if (mode === 'room' && !contact) e.contact = 'Add a number so people can reach you.'
    return e
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault()
    const e = validate()
    setErrors(e)
    const first = Object.keys(e)[0]
    if (first) {
      document.getElementById(`f-${first}`)?.focus()
      return
    }
    setState('busy')
    const a = areaBySlug(area)!
    const post: NewPost = {
      source: mode === 'link' ? sourceForUrl(url) : 'community',
      source_url: mode === 'link' ? url : null,
      kind: kind as Kind,
      rent: Number(rent),
      deposit: deposit ? Number(deposit) : null,
      area_slug: area,
      locality: locality.trim() || null,
      lat: a.lat + (Math.random() - 0.5) * 0.008,
      lng: a.lng + (Math.random() - 0.5) * 0.008,
      furnishing: furnishing || null,
      gender: gender || null,
      tenant_pref: null,
      poster_kind: poster,
      food_included: kind === 'pg' ? food : null,
      title: `${kindLabel(kind as Kind)} in ${locality.trim() || a.name}`,
      notes: notes.trim() || null,
      available_from: from || null,
    }
    try {
      const id = await createPost(post, mode === 'room' ? contact.trim() : null)
      if (mode === 'room' && photos.length) {
        try {
          await uploadPhotos(id, photos)
        } catch (x) {
          // The post itself is saved; say so plainly and point to where photos can be added.
          setPhotoFail({ id, message: (x as Error).message })
          setState('idle')
          return
        }
      }
      navigate(`/l/${id}`)
    } catch (x) {
      setServerError((x as Error).message)
      setState('error')
    }
  }

  const help = (k: keyof Errors, text = '') => (
    <span id={`h-${k}`} className={errors[k] ? 'helper helper--error' : 'helper'}>
      {errors[k] ?? text}
    </span>
  )

  return (
    <form className="form" onSubmit={submit} noValidate>
      {mode === 'link' && (
        <label className="label">
          Link to the post
          <input
            id="f-url"
            className="input"
            type="url"
            inputMode="url"
            name="url"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value)
              const u = firstUrl(e.target.value)
              if (u && u !== e.target.value) setUrl(u)
            }}
            aria-invalid={Boolean(errors.url)}
            aria-describedby="h-url"
            placeholder="https://www.facebook.com/groups/…"
          />
          {help('url', 'Only the link is saved, not the photos or text.')}
        </label>
      )}
      {mode === 'link' && prefill?.text && (
        <p className="note">We filled in what we could read from the shared post. Check each field before saving.</p>
      )}
      <fieldset aria-describedby="h-kind">
        <legend>What kind of place</legend>
        <div className="chips">
          {KINDS.map((k) => (
            <label className="chip" key={k.id}>
              <input id={k.id === KINDS[0].id ? 'f-kind' : undefined} type="radio" name="kind" checked={kind === k.id} onChange={() => setKind(k.id)} />
              <span>{k.label}</span>
            </label>
          ))}
        </div>
        {help('kind')}
      </fieldset>
      <div className="form__grid">
        <label className="label">
          Rent a month (₹)
          <input id="f-rent" className="input" inputMode="numeric" name="rent" value={rent} onChange={(e) => setRent(e.target.value.replace(/\D/g, ''))} aria-invalid={Boolean(errors.rent)} aria-describedby="h-rent" aria-required="true" />
          {help('rent', kind === 'pg' || kind === 'shared' ? 'Per bed or per person.' : '')}
        </label>
        <label className="label">
          Deposit (₹), if any
          <input className="input" inputMode="numeric" name="deposit" value={deposit} onChange={(e) => setDeposit(e.target.value.replace(/\D/g, ''))} />
          <span className="helper" />
        </label>
        <label className="label">
          Area
          <select id="f-area" className="select" value={area} onChange={(e) => setArea(e.target.value)} aria-invalid={Boolean(errors.area)} aria-describedby="h-area" aria-required="true">
            <option value="">Choose the nearest area</option>
            {ZONES.map((z) => (
              <optgroup key={z.id} label={z.label}>
                {AREAS.filter((a) => a.zone === z.id).map((a) => (
                  <option key={a.slug} value={a.slug}>
                    {a.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {help('area')}
        </label>
        <label className="label">
          Landmark or street, optional
          <input className="input" name="locality" maxLength={80} value={locality} onChange={(e) => setLocality(e.target.value)} placeholder="Near Kasba new market" />
          <span className="helper">Not the full address.</span>
        </label>
        <label className="label">
          Furniture
          <select className="select" value={furnishing ?? ''} onChange={(e) => setFurnishing(e.target.value as NewPost['furnishing'])}>
            <option value="">Not sure</option>
            <option value="full">Furnished</option>
            <option value="semi">Semi-furnished</option>
            <option value="unfurnished">Empty</option>
          </select>
          <span className="helper" />
        </label>
        <label className="label">
          Who can stay
          <select className="select" value={gender ?? ''} onChange={(e) => setGender(e.target.value as NewPost['gender'])}>
            <option value="">Anyone</option>
            <option value="female">Women only</option>
            <option value="male">Men only</option>
          </select>
          <span className="helper" />
        </label>
        {mode === 'room' && (
          <>
            <label className="label">
              You are the
              <select className="select" value={poster ?? 'owner'} onChange={(e) => setPoster(e.target.value as NewPost['poster_kind'])}>
                <option value="owner">Owner</option>
                <option value="tenant">Tenant looking for a flatmate</option>
                <option value="agent">Broker</option>
                <option value="operator">PG operator</option>
              </select>
              <span className="helper">Brokers are labelled as brokers.</span>
            </label>
            <label className="label">
              Available from, optional
              <input className="input" type="date" name="from" value={from} onChange={(e) => setFrom(e.target.value)} />
              <span className="helper" />
            </label>
          </>
        )}
      </div>
      {kind === 'pg' && (
        <label className="choice">
          <input type="checkbox" checked={food} onChange={(e) => setFood(e.target.checked)} /> Food included
        </label>
      )}
      {mode === 'room' && (
        <>
          <label className="label">
            A few words, optional
            <textarea className="textarea" maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Second floor, 5 minutes from Kalighat metro." />
            <span className="helper" />
          </label>
          <PhotoPicker value={photos} onChange={setPhotos} />
          <label className="label">
            Phone or WhatsApp number
            <input id="f-contact" className="input" type="tel" inputMode="tel" autoComplete="tel" name="contact" value={contact} onChange={(e) => setContact(e.target.value)} aria-invalid={Boolean(errors.contact)} aria-describedby="h-contact" aria-required="true" />
            {help('contact', 'Shown only when someone taps “Show phone number”.')}
          </label>
        </>
      )}
      {state === 'error' && (
        <p className="form__error" role="alert">
          Your post didn’t save: {serverError}
        </p>
      )}
      {photoFail && (
        <div className="note" role="alert">
          <p>
            <strong>Your post is live, but the photos didn’t all upload.</strong> {photoFail.message}
          </p>
          <p>
            <Link to={`/l/${photoFail.id}`}>See your post</Link> or add photos again from <Link to="/mine">My posts</Link>.
          </p>
        </div>
      )}
      <p>
        <button type="submit" className="btn btn--primary" disabled={state === 'busy' || !!photoFail} aria-busy={state === 'busy'}>
          {state === 'busy' ? <><span className="spinner keep-motion" aria-hidden="true" /> Saving…</> : mode === 'link' ? 'Add listing' : 'Publish post'}
        </button>
      </p>
    </form>
  )
}
