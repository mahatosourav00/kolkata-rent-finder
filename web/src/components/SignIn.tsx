import type { Session } from '@supabase/supabase-js'
import { useEffect, useState, type ReactNode } from 'react'
import { getSession, isLive, onAuth, signInWithEmail, signInWithGoogle } from '../lib/data'

export function useSession() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  useEffect(() => {
    getSession().then(setSession)
    return onAuth(setSession)
  }, [])
  return session
}

/** Renders children only for a signed-in user; otherwise a short sign-in panel. */
export function RequireSignIn({ why, children }: { why: string; children: (s: Session) => ReactNode }) {
  const session = useSession()
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [err, setErr] = useState('')

  if (!isLive) {
    return (
      <div className="state">
        <h3>Posting isn’t switched on yet</h3>
        <p>This preview has no database connected. Browsing and searching work as normal.</p>
      </div>
    )
  }
  if (session === undefined) return <p className="muted">Checking sign-in…</p>
  if (session) return <>{children(session)}</>

  const back = location.pathname + location.search
  return (
    <div className="signin">
      <p>{why}</p>
      <button type="button" className="btn btn--primary" onClick={() => signInWithGoogle(back)}>
        Continue with Google
      </button>
      <form
        className="signin"
        onSubmit={async (e) => {
          e.preventDefault()
          setState('sending')
          try {
            await signInWithEmail(email, back)
            setState('sent')
          } catch (x) {
            setErr((x as Error).message)
            setState('error')
          }
        }}
      >
        <label className="label">
          Or get a sign-in link by email
          <input
            className="input"
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            required
            value={email}
            aria-invalid={state === 'error'}
            aria-describedby="email-help"
            onChange={(e) => setEmail(e.target.value)}
          />
          <span id="email-help" className={state === 'error' ? 'helper helper--error' : 'helper'}>
            {state === 'sent' ? 'Link sent. Open it on this phone to finish signing in.' : state === 'error' ? `That didn’t send: ${err}` : ''}
          </span>
        </label>
        <button type="submit" className="btn btn--secondary" disabled={state === 'sending'} aria-busy={state === 'sending'}>
          {state === 'sending' ? 'Sending…' : 'Email me a link'}
        </button>
      </form>
    </div>
  )
}
