import { useEffect, useId, useRef, useState } from 'react'
import { MAX_PHOTOS, shrink, type Shrunk } from '../lib/photos'

/**
 * Choose photos from the phone (or take one). Each is shrunk right away, so the person
 * sees exactly what will be uploaded. `already` counts photos the listing has saved.
 */
export function PhotoPicker({ value, onChange, already = 0 }: { value: Shrunk[]; onChange: (v: Shrunk[]) => void; already?: number }) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const room = MAX_PHOTOS - already - value.length

  // Free the local previews when the picker goes away.
  const latest = useRef(value)
  latest.current = value
  useEffect(() => () => latest.current.forEach((p) => URL.revokeObjectURL(p.url)), [])

  const add = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    const errs: string[] = []
    const next = [...value]
    const list = [...files]
    if (list.length > room) errs.push(`Only ${room} more photo${room === 1 ? '' : 's'} fit; the rest were left out.`)
    for (const f of list.slice(0, Math.max(0, room))) {
      try {
        next.push(await shrink(f))
      } catch (e) {
        errs.push((e as Error).message)
      }
    }
    onChange(next)
    setErrors(errs)
    setBusy(false)
    if (input.current) input.current.value = ''
  }

  return (
    <div className="photos-pick">
      <div className="label" id={`${id}-label`}>
        Photos (optional, up to {MAX_PHOTOS})
        <span className="helper">Rooms, kitchen, bathroom and the view from the window help most. Location data hidden in photos is removed before upload.</span>
      </div>
      {value.length > 0 && (
        <ul className="thumbs" aria-labelledby={`${id}-label`}>
          {value.map((p, i) => (
            <li key={p.url} className="thumb">
              <img src={p.url} alt={`Photo ${already + i + 1} to upload`} width={p.width} height={p.height} />
              <button
                type="button"
                className="thumb__remove"
                aria-label={`Remove photo ${already + i + 1}`}
                onClick={() => {
                  URL.revokeObjectURL(p.url)
                  onChange(value.filter((x) => x !== p))
                }}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="currentColor">
                  <path d="m6.4 5.3 5.6 5.6 5.6-5.6 1.1 1.1-5.6 5.6 5.6 5.6-1.1 1.1-5.6-5.6-5.6 5.6-1.1-1.1 5.6-5.6-5.6-5.6 1.1-1.1Z" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      {room > 0 && (
        <>
          <input
            ref={input}
            id={id}
            className="visually-hidden"
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => add(e.target.files)}
          />
          <label htmlFor={id} className="btn btn--secondary photos-pick__add" aria-busy={busy}>
            {busy ? 'Preparing photos…' : value.length + already ? 'Add more photos' : 'Add photos'}
          </label>
        </>
      )}
      <p className="small muted">
        {already + value.length} of {MAX_PHOTOS}
      </p>
      {errors.map((e) => (
        <p key={e} className="form__error small" role="alert">
          {e}
        </p>
      ))}
    </div>
  )
}
