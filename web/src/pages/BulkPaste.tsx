import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { RequireSignIn } from '../components/SignIn'
import { AREAS, areaBySlug, ZONES } from '../lib/areas'
import { readPosts, sameKey } from '../lib/bulk'
import { createPost, type NewPost } from '../lib/data'
import { sourceForUrl } from '../lib/parse'
import { KINDS, kindLabel, type Kind } from '../lib/types'

interface Row {
  key: number
  text: string
  url: string | null
  kind: Kind | ''
  rent: string
  area: string
  gender: NewPost['gender']
  furnishing: NewPost['furnishing']
  deposit: number | null
  food: boolean | null
  seeking: boolean
  repeatOf: number | null
  add: boolean
  result?: { ok: true; id: string } | { ok: false; message: string }
}

const MAX_ROWS = 40 // matches the database's limit of 40 shared listings an hour

function missing(r: Row): string[] {
  const out: string[] = []
  if (!r.kind) out.push('kind of place')
  const n = Number(r.rent)
  if (!n || n < 500 || n > 500000) out.push('rent')
  if (!r.area) out.push('area')
  return out
}

function validUrl(u: string) {
  try {
    return /^https?:$/.test(new URL(u).protocol)
  } catch {
    return false
  }
}

export function BulkPastePage() {
  const [raw, setRaw] = useState('')
  const [rows, setRows] = useState<Row[] | null>(null)

  function read(ev: FormEvent) {
    ev.preventDefault()
    const seen = new Map<string, number>()
    const found = readPosts(raw).slice(0, MAX_ROWS)
    setRows(
      found.map((f, i) => {
        const k = sameKey(f.parsed)
        const repeatOf = k && seen.has(k) ? seen.get(k)! : null
        if (k && !seen.has(k)) seen.set(k, i + 1)
        const r: Row = {
          key: i + 1,
          text: f.text,
          url: f.url,
          kind: f.parsed.kind ?? '',
          rent: f.parsed.rent ? String(f.parsed.rent) : '',
          area: f.parsed.area_slug ?? '',
          gender: f.parsed.gender,
          furnishing: f.parsed.furnishing,
          deposit: f.parsed.deposit,
          food: f.parsed.kind === 'pg' && /with food|food included|meals? included|including food/i.test(f.text) ? true : null,
          seeking: f.seeking,
          repeatOf,
          add: false,
        }
        r.add = !r.seeking && repeatOf === null && missing(r).length === 0
        return r
      }),
    )
  }

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs!.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  return (
    <div className="container page page--narrow">
      <div>
        <h1>Add many Facebook posts</h1>
        <p className="lead muted">Paste posts from a Facebook group or page, check what we read, and add them all at once.</p>
      </div>
      <details className="more">
        <summary>How to copy posts from Facebook</summary>
        <div className="more__body prose">
          <p>
            <strong>On a computer:</strong> open the group, scroll down until the posts you want have loaded, drag across them with the mouse, copy
            (Ctrl+C) and paste below. Everything in between, such as reactions and comment counts, is ignored.
          </p>
          <p>
            <strong>On a phone:</strong> open a post, tap and hold its text, choose Select all, then Copy, and paste below. Add a blank line, then the next
            post.
          </p>
          <p>Only the facts you check and the link are saved. The post text, names and phone numbers stay on this screen and are not stored.</p>
        </div>
      </details>

      <form className="form" onSubmit={read} noValidate>
        <label className="label">
          Posts
          <textarea
            className="textarea bulk__paste"
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            placeholder={'2BHK for rent at Behala, 12000 a month…\n\n1 RK near Kalighat metro, rent 6500…'}
          />
          <span className="helper">Up to {MAX_ROWS} posts at a time.</span>
        </label>
        <p>
          <button type="submit" className="btn btn--primary" disabled={!raw.trim()}>
            Read posts
          </button>
        </p>
      </form>

      {rows && <Review rows={rows} update={update} />}
    </div>
  )
}

function Review({ rows, update }: { rows: Row[]; update: (key: number, patch: Partial<Row>) => void }) {
  const [groupUrl, setGroupUrl] = useState('')
  const [urlError, setUrlError] = useState('')
  const [busy, setBusy] = useState<{ done: number; of: number } | null>(null)

  const chosen = useMemo(() => rows.filter((r) => r.add && !r.result?.ok), [rows])
  const ready = chosen.filter((r) => missing(r).length === 0)
  const needsGroup = ready.some((r) => !r.url)
  const added = rows.filter((r) => r.result?.ok).length

  if (rows.length === 0) {
    return (
      <div className="state" role="status">
        <h3>No rental posts found</h3>
        <p>We couldn’t find a kind of place or a rent in that text. Check that you pasted the posts themselves.</p>
      </div>
    )
  }

  async function save() {
    if (needsGroup && !validUrl(groupUrl)) {
      setUrlError('Paste the link to the group or page, starting with https://')
      document.getElementById('f-group')?.focus()
      return
    }
    setUrlError('')
    setBusy({ done: 0, of: ready.length })
    for (const [i, r] of ready.entries()) {
      const a = areaBySlug(r.area)!
      const url = r.url ?? groupUrl
      const post: NewPost = {
        source: sourceForUrl(url),
        source_url: url,
        kind: r.kind as Kind,
        rent: Number(r.rent),
        deposit: r.deposit,
        area_slug: r.area,
        locality: null,
        lat: a.lat + (Math.random() - 0.5) * 0.008,
        lng: a.lng + (Math.random() - 0.5) * 0.008,
        furnishing: r.furnishing,
        gender: r.gender,
        tenant_pref: null,
        poster_kind: null,
        food_included: r.kind === 'pg' ? r.food : null,
        title: `${kindLabel(r.kind as Kind)} in ${a.name}`,
        notes: null,
        available_from: null,
      }
      try {
        const id = await createPost(post, null)
        update(r.key, { result: { ok: true, id } })
      } catch (x) {
        update(r.key, { result: { ok: false, message: (x as Error).message } })
      }
      setBusy({ done: i + 1, of: ready.length })
    }
    setBusy(null)
  }

  return (
    <section aria-labelledby="found">
      <h2 id="found">
        Found {rows.length} post{rows.length === 1 ? '' : 's'}
      </h2>
      <p className="muted">
        Ticked ones will be added. We left out people asking for a place, repeats, and posts missing a fact; fix those below to add them.
      </p>
      <ol className="bulk__list">
        {rows.map((r) => (
          <BulkRow key={r.key} row={r} update={update} />
        ))}
      </ol>

      <RequireSignIn why="Sign in to add these. You can remove them later from My posts. We never show your email.">
        {() => (
          <div className="form">
            {needsGroup && (
              <label className="label">
                Link to the group or page they came from
                <input
                  id="f-group"
                  className="input"
                  type="url"
                  inputMode="url"
                  value={groupUrl}
                  onChange={(e) => setGroupUrl(e.target.value.trim())}
                  aria-invalid={Boolean(urlError)}
                  aria-describedby="h-group"
                  placeholder="https://www.facebook.com/groups/…"
                />
                <span id="h-group" className={urlError ? 'helper helper--error' : 'helper'}>
                  {urlError || 'Posts without their own link will point here, so people can find the original.'}
                </span>
              </label>
            )}
            <p>
              <button type="button" className="btn btn--primary" disabled={!ready.length || !!busy} aria-busy={!!busy} onClick={save}>
                {busy ? (
                  <>
                    <span className="spinner keep-motion" aria-hidden="true" /> Adding {busy.done + 1} of {busy.of}…
                  </>
                ) : (
                  `Add ${ready.length} listing${ready.length === 1 ? '' : 's'}`
                )}
              </button>
            </p>
            {added > 0 && !busy && (
              <p role="status">
                {added} added. See them in <Link to="/mine">My posts</Link>; each shows for 30 days.
              </p>
            )}
          </div>
        )}
      </RequireSignIn>
    </section>
  )
}

function BulkRow({ row: r, update }: { row: Row; update: (key: number, patch: Partial<Row>) => void }) {
  const gaps = missing(r)
  const id = `b${r.key}`
  const done = r.result?.ok
  return (
    <li className="bulk__row" aria-labelledby={`${id}-t`}>
      <div className="bulk__head">
        <label className="choice">
          <input type="checkbox" checked={r.add || !!done} disabled={done} onChange={(e) => update(r.key, { add: e.target.checked })} />
          <span id={`${id}-t`}>
            Post {r.key}
            {r.kind && r.rent && r.area && `: ${kindLabel(r.kind)}, ₹${Number(r.rent).toLocaleString('en-IN')}, ${areaBySlug(r.area)?.name}`}
          </span>
        </label>
        <span className="bulk__flags">
          {r.seeking && <span className="badge">Someone looking, not offering</span>}
          {r.repeatOf && <span className="badge">Same as post {r.repeatOf}</span>}
          {gaps.length > 0 && <span className="badge badge--warn">Needs {gaps.join(', ')}</span>}
          {r.url && <span className="badge">Has its own link</span>}
        </span>
      </div>
      {done ? (
        <p className="small">
          Added. <Link to={`/l/${(r.result as { id: string }).id}`}>See it</Link>
        </p>
      ) : (
        <div className="bulk__fields">
          <label className="label">
            Kind
            <select className="select" value={r.kind} onChange={(e) => update(r.key, { kind: e.target.value as Kind })}>
              <option value="">Choose</option>
              {KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
          </label>
          <label className="label">
            Rent (₹)
            <input className="input" inputMode="numeric" value={r.rent} onChange={(e) => update(r.key, { rent: e.target.value.replace(/\D/g, '') })} />
          </label>
          <label className="label">
            Area
            <select className="select" value={r.area} onChange={(e) => update(r.key, { area: e.target.value })}>
              <option value="">Choose</option>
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
          </label>
        </div>
      )}
      {r.result && !r.result.ok && (
        <p className="form__error" role="alert">
          Not added: {r.result.message}
        </p>
      )}
      {!done && (
        <details>
          <summary className="small">Show the post</summary>
          <p className="bulk__text small muted">{r.text}</p>
        </details>
      )}
    </li>
  )
}
