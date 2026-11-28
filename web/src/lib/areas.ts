import raw from '../../../data/areas.json'

export interface Area {
  slug: string
  name: string
  zone: 'central' | 'south' | 'north' | 'east' | 'howrah' | 'hooghly'
  lat: number
  lng: number
  aliases: string[]
}

export const AREAS = (raw as Area[]).slice().sort((a, b) => a.name.localeCompare(b.name))

export const ZONES: { id: Area['zone']; label: string }[] = [
  { id: 'central', label: 'Central Kolkata' },
  { id: 'south', label: 'South Kolkata' },
  { id: 'north', label: 'North Kolkata and suburbs' },
  { id: 'east', label: 'Salt Lake, New Town and the east' },
  { id: 'howrah', label: 'Howrah' },
  { id: 'hooghly', label: 'Hooghly' },
]

const bySlug = new Map(AREAS.map((a) => [a.slug, a]))
export const areaBySlug = (slug: string | null | undefined) => (slug ? bySlug.get(slug) : undefined)
export const areaName = (slug: string | null | undefined) => areaBySlug(slug)?.name ?? null

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `
const aliasIndex = AREAS.flatMap((a) => [a.name, ...a.aliases].map((al) => [norm(al), a.slug] as const)).sort(
  (x, y) => y[0].length - x[0].length,
)

/** Same rule as the collector: the longest alias found in the text wins. */
export function matchArea(text: string): string | null {
  const t = norm(text)
  for (const [alias, slug] of aliasIndex) if (t.includes(alias)) return slug
  return null
}
