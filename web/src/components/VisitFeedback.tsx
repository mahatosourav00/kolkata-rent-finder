import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { giveFeedback, isLive, visitSummary, type VisitSummary } from '../lib/data'
import type { Listing } from '../lib/types'
import { useSession } from './SignIn'

/** "Did it match the post?" from people who went to see the place. Totals only. */
export function VisitFeedback({ l }: { l: Listing }) {
  const session = useSession()
  const [sum, setSum] = useState<VisitSummary | null>(null)
  const [step, setStep] = useState<'idle' | 'broker' | 'saving' | 'done' | 'error'>('idle')
  const [matched, setMatched] = useState<boolean | null>(null)

  useEffect(() => {
    if (!l.id) return
    visitSummary(l.id).then(setSum).catch(() => setSum(null))
  }, [l.id, step])

  if (!isLive || !l.id) return null
  const broker = l.poster_kind === 'agent'

  const send = async (m: boolean, honest: boolean | null) => {
    setStep('saving')
    try {
      await giveFeedback(l.id!, m, honest)
      setStep('done')
    } catch {
      setStep('error')
    }
  }

  return (
    <section className="visits" aria-labelledby="visits-title">
      <h3 id="visits-title">From people who visited</h3>
      {sum && sum.visits > 0 ? (
        <p>
          <strong>
            {sum.matched} of {sum.visits}
          </strong>{' '}
          {sum.visits === 1 ? 'visitor says' : 'visitors say'} it matched the post.
          {sum.broker_answers > 0 && ` ${sum.broker_honest} of ${sum.broker_answers} found the broker honest.`}
        </p>
      ) : (
        <p className="small muted">Nobody has said yet whether this matched the post.</p>
      )}
      {step === 'done' ? (
        <p className="small">Thanks, that helps the next person.</p>
      ) : !session ? (
        <p className="small">
          Went to see it? <Link to="/mine">Sign in</Link> to say whether it matched.
        </p>
      ) : step === 'broker' ? (
        <div className="group">
          <p className="small">Was the broker honest about the place and the charges?</p>
          <div className="chips">
            <button type="button" className="chip-btn" onClick={() => send(matched!, true)}>
              Yes
            </button>
            <button type="button" className="chip-btn" onClick={() => send(matched!, false)}>
              No
            </button>
            <button type="button" className="chip-btn" onClick={() => send(matched!, null)}>
              Skip
            </button>
          </div>
        </div>
      ) : (
        <div className="group">
          <p className="small">Went to see it? Did it match the post?</p>
          <div className="chips">
            {[true, false].map((m) => (
              <button
                key={String(m)}
                type="button"
                className="chip-btn"
                disabled={step === 'saving'}
                onClick={() => {
                  setMatched(m)
                  if (broker) setStep('broker')
                  else send(m, null)
                }}
              >
                {m ? 'Yes, it matched' : 'No, it didn’t'}
              </button>
            ))}
          </div>
          {step === 'error' && <p className="form__error small">That didn’t save. Try again.</p>}
        </div>
      )}
    </section>
  )
}
