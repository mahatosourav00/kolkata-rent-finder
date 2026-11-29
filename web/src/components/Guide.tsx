import { useEffect, useRef, useState } from 'react'

const KEY = 'krf-guide-seen'

const STEPS: { title: string; body: string }[] = [
  {
    title: 'Every rental in Kolkata, on one map',
    body: 'Flats, PGs and shared rooms from Magicbricks, Square Yards, PropertyWala and Telegram, gathered every few hours. The yellow glow shows where they are; each tag shows a rent.',
  },
  {
    title: 'Is the rent fair?',
    body: 'Each place is compared with similar ones in the same area, and gets a score out of 10 for value, getting around and how complete the listing is. Open any place to see how its score was worked out.',
  },
  {
    title: 'What moving in really costs',
    body: 'Deposit, brokerage and the first month, added up. Set your office or college to see how far each place is, and find metro, markets and hospitals nearby.',
  },
  {
    title: 'Stay safe',
    body: 'Never pay a token or advance before you see the place. Save places with the heart to compare them side by side.',
  },
]

function seen(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return true
  }
}

/** A short first-visit introduction, shown once and again whenever asked. */
export function Guide({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [step, setStep] = useState(0)
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      setStep(0)
      d.showModal()
    } else if (!open && d.open) d.close()
  }, [open])
  const done = () => {
    try {
      localStorage.setItem(KEY, '1')
    } catch {
      /* private mode */
    }
    onClose()
  }
  const s = STEPS[step]
  const last = step === STEPS.length - 1
  return (
    <dialog ref={ref} className="guide" aria-labelledby="guide-title" onClose={done}>
      <ol className="guide__dots" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
        {STEPS.map((x, i) => (
          <li key={x.title} data-on={i <= step || undefined} />
        ))}
      </ol>
      <h2 id="guide-title">{s.title}</h2>
      <p>{s.body}</p>
      <div className="guide__foot">
        <button type="button" className="link-btn" onClick={done}>
          Skip
        </button>
        <span className="guide__nav">
          {step > 0 && (
            <button type="button" className="btn btn--secondary" onClick={() => setStep(step - 1)}>
              Back
            </button>
          )}
          <button type="button" className="btn btn--primary" onClick={() => (last ? done() : setStep(step + 1))}>
            {last ? 'Start looking' : 'Next'}
          </button>
        </span>
      </div>
    </dialog>
  )
}

/** Whether to show the guide on this visit: only the first time. */
export const firstVisit = () => !seen()
