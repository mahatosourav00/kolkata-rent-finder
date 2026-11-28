import { areaBySlug } from '../lib/areas'

const q = encodeURIComponent

/**
 * What people say about a place, on the sites where they already say it. We link out and
 * never copy: reviews belong to the people who wrote them and to the site they wrote on.
 */
export function reviewLinks(opts: { area?: string | null; locality?: string | null; society?: string | null }) {
  const area = areaBySlug(opts.area)?.name.replace(/ \(.*\)/, '') ?? null
  const inArea = (s: string) => !!area && area.toLowerCase().includes(s.toLowerCase())
  const place = [opts.locality && !inArea(opts.locality) ? opts.locality : null, area].filter(Boolean).join(', ') || 'Kolkata'
  const links: { site: string; href: string; note: string }[] = []
  if (opts.society) {
    links.push({
      site: `${opts.society} on Google Maps`,
      href: `https://www.google.com/maps/search/?api=1&query=${q(`${opts.society}, ${place}, Kolkata`)}`,
      note: 'Ratings and reviews of the building',
    })
  }
  links.push(
    {
      site: `${place} on Google Maps`,
      href: `https://www.google.com/maps/search/?api=1&query=${q(`${place}, Kolkata`)}`,
      note: 'Photos, reviews and what’s around',
    },
    {
      site: 'r/kolkata on Reddit',
      href: `https://www.reddit.com/r/kolkata/search/?q=${q(`${area ?? place} rent OR living OR safe`)}&restrict_sr=1`,
      note: 'What locals say about living there',
    },
    {
      site: 'Google',
      href: `https://www.google.com/search?q=${q(`living in ${area ?? place} Kolkata reviews waterlogging safety`)}`,
      note: 'Waterlogging, safety, power cuts and more',
    },
  )
  return links
}

export function ReviewLinks({ heading = 'h3', ...opts }: { heading?: 'h2' | 'h3'; area?: string | null; locality?: string | null; society?: string | null }) {
  const H = heading
  return (
    <section className="portals" aria-labelledby="reviews-title">
      <H id="reviews-title">What people say about it</H>
      <p className="small muted">Reviews written by residents on other sites. They open in a new tab.</p>
      <ul>
        {reviewLinks(opts).map((p) => (
          <li key={p.site}>
            <a href={p.href} target="_blank" rel="noopener noreferrer">
              {p.site}
            </a>
            <span className="small muted">{p.note}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
