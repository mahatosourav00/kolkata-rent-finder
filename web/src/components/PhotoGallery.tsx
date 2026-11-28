import { useEffect, useRef, useState } from 'react'
import type { Gallery } from '../lib/portalPhotos'

/** A swipeable strip of photos; tap one to see it large. Broken images drop out quietly. */
export function PhotoGallery({ gallery, title, sourceUrl }: { gallery: Gallery; title: string; sourceUrl?: string | null }) {
  const [broken, setBroken] = useState<Set<string>>(new Set())
  const list = gallery.items.filter((p) => !broken.has(p.src))
  const dlg = useRef<HTMLDialogElement>(null)
  const [at, setAt] = useState<number | null>(null)
  const portal = gallery.credit !== null

  useEffect(() => {
    if (at == null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setAt((i) => (i! + 1) % list.length)
      if (e.key === 'ArrowLeft') setAt((i) => (i! - 1 + list.length) % list.length)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [at, list.length])

  if (list.length === 0) return null
  const drop = (src: string) => setBroken((b) => new Set(b).add(src))
  const open = (i: number) => {
    setAt(i)
    dlg.current?.showModal()
  }
  const shown = at != null ? list[at] : null
  const caption = (i: number) => (list[i].group === 'society' ? 'the building or society' : `the ${title}`)
  // Portal images load straight from the portal; send no referrer so they don't learn what people browse here.
  const imgProps = portal ? { referrerPolicy: 'no-referrer' as const } : {}

  return (
    <div className="gallery-wrap">
      <ul className="gallery" aria-label={`Photos of the ${title}`}>
        {list.map((p, i) => (
          <li key={p.src}>
            <button type="button" className="gallery__item" onClick={() => open(i)} aria-label={`Open photo ${i + 1} of ${list.length}, ${caption(i)}`}>
              <img src={p.src} alt="" width={p.width} height={p.height} loading={i < 2 ? 'eager' : 'lazy'} decoding="async" onError={() => drop(p.src)} {...imgProps} />
              {p.group === 'society' && <span className="gallery__tag">Society</span>}
            </button>
          </li>
        ))}
      </ul>
      <p className="small muted">
        {portal ? (
          <>
            Photos: {gallery.credit}
            {sourceUrl && (
              <>
                {', '}
                <a href={sourceUrl} target="_blank" rel="noopener noreferrer">
                  see the original listing
                </a>
              </>
            )}
            .
          </>
        ) : (
          'Photos from the person who posted.'
        )}{' '}
        {list.length > 1 ? 'Swipe for more.' : ''}
      </p>
      <dialog ref={dlg} className="lightbox" aria-label="Photo" onClose={() => setAt(null)} onClick={(e) => e.target === e.currentTarget && dlg.current?.close()}>
        {shown && (
          <figure>
            <img src={shown.src} alt={`Photo ${at! + 1} of ${list.length}, ${caption(at!)}`} width={shown.width} height={shown.height} onError={() => drop(shown.src)} {...imgProps} />
            <figcaption>
              {list.length > 1 && (
                <button type="button" className="btn btn--secondary" onClick={() => setAt((at! - 1 + list.length) % list.length)}>
                  Previous
                </button>
              )}
              <span>
                {at! + 1} of {list.length}
                {shown.group === 'society' ? ', the society' : ''}
                {portal ? `. Photo: ${gallery.credit}` : ''}
              </span>
              {list.length > 1 && (
                <button type="button" className="btn btn--secondary" onClick={() => setAt((at! + 1) % list.length)}>
                  Next
                </button>
              )}
              <button type="button" className="btn btn--primary" onClick={() => dlg.current?.close()}>
                Close
              </button>
            </figcaption>
          </figure>
        )}
      </dialog>
    </div>
  )
}
