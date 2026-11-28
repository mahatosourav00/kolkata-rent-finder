import { isSaved, toggleSaved, useSaved } from '../lib/saved'
import type { Listing } from '../lib/types'

const HEART = 'M12 20.3 10.6 19C5.6 14.5 2.5 11.7 2.5 8.3A4.8 4.8 0 0 1 7.3 3.5c1.7 0 3.3.8 4.7 2.1 1.4-1.3 3-2.1 4.7-2.1a4.8 4.8 0 0 1 4.8 4.8c0 3.4-3.1 6.2-8.1 10.7L12 20.3Z'

/** Heart toggle. `label` shows text beside the icon (on the card); rows use the icon alone. */
export function SaveButton({ l, label = false }: { l: Listing; label?: boolean }) {
  const saved = isSaved(useSaved(), l.id)
  const name = saved ? 'Saved' : 'Save'
  return (
    <button
      type="button"
      className={label ? 'btn btn--secondary save' : 'icon-btn save'}
      aria-pressed={saved}
      aria-label={label ? undefined : saved ? 'Remove from my list' : 'Save to my list'}
      title={saved ? 'Remove from my list' : 'Save to my list'}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        toggleSaved(l)
      }}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path d={HEART} />
      </svg>
      {label && name}
    </button>
  )
}
