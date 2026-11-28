import { areaBySlug } from './areas'
import type { Kind } from './types'

export interface PortalLink {
  site: string
  href: string
  /** true when the link already carries the type and budget; false when you pick the area on the site */
  prefilled: boolean
}

const BEDROOMS: Partial<Record<Kind, number>> = { '1bhk': 1, '2bhk': 2, '3bhk': 3, '4bhk': 4 }

/**
 * Searches on sites we cannot collect from. Only Magicbricks' search parameters
 * are verified (docs/sources.md); the others open that site's Kolkata rent page.
 */
export function portalLinks(opts: { kind?: Kind | null; max?: number | null; area?: string | null }): PortalLink[] {
  const area = areaBySlug(opts.area)
  const areaWords = area ? area.name.replace(/ \(.*\)/, '').split(/ & |, /)[0] : ''
  const links: PortalLink[] = []

  if (opts.kind === 'pg' || opts.kind === 'shared') {
    links.push({ site: 'Magicbricks PG', href: 'https://www.magicbricks.com/pg-in-kolkata-pppfr', prefilled: false })
  } else {
    const q = new URLSearchParams({ cityName: 'Kolkata' })
    const bed = opts.kind ? BEDROOMS[opts.kind] : undefined
    if (bed) q.set('bedroom', String(bed))
    if (opts.max) q.set('BudgetMax', String(opts.max))
    links.push({
      site: 'Magicbricks',
      href: `https://www.magicbricks.com/property-for-rent/residential-real-estate?${q}`,
      prefilled: Boolean(bed || opts.max),
    })
  }
  links.push(
    { site: '99acres', href: 'https://www.99acres.com/property-for-rent-in-kolkata-ffid', prefilled: false },
    { site: 'Housing.com', href: 'https://housing.com/in/rent/flats-for-rent-in-kolkata', prefilled: false },
    { site: 'OLX', href: 'https://www.olx.in/kolkata_g4058980/for-rent-houses-apartments_c1723', prefilled: false },
    {
      site: 'Facebook groups',
      href: `https://www.facebook.com/search/posts/?q=${encodeURIComponent(
        [opts.kind && opts.kind !== 'house' ? opts.kind.replace('bhk', ' bhk') : 'flat', 'rent', areaWords || 'kolkata'].join(' '),
      )}`,
      prefilled: true,
    },
  )
  return links
}
