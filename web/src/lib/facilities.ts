import type { Listing } from './types'

/**
 * "Must have" facilities, read from what a listing says (its amenities, the terms read from its
 * description, its parking). Most listings say nothing about these, so a listing that doesn't
 * mention one is treated as not having it. Keep in step with HAS_RULES in collector/krf/normalize.py,
 * which writes the same ids into details.has so the database can filter on them.
 */
export const FACILITIES = [
  { id: 'lift', label: 'Lift', test: /\blift\b|elevator/i },
  { id: 'power', label: 'Power backup', test: /power\s*back\s*-?\s*up|generator|inverter/i },
  { id: 'parking', label: 'Parking', test: /^(?!.*visitor).*parking/i },
  { id: 'ac', label: 'AC', test: /air[\s-]?condition|\bac\b/i },
  { id: 'security', label: 'Security', test: /security|cctv|guard/i },
] as const

export type Facility = (typeof FACILITIES)[number]['id']
export const isFacility = (s: string): s is Facility => FACILITIES.some((f) => f.id === s)

export function facilitiesOf(l: Pick<Listing, 'details'>): Set<Facility> {
  const d = l.details ?? {}
  if (Array.isArray(d.has)) return new Set(d.has.filter(isFacility))
  const said = [...(d.amenities ?? []), ...(d.terms ?? [])]
  const out = new Set<Facility>()
  for (const f of FACILITIES) if (said.some((s) => f.test.test(s))) out.add(f.id)
  if (d.parking && !/^none$/i.test(d.parking)) out.add('parking')
  return out
}
