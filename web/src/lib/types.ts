export type Kind = 'rk' | '1bhk' | '2bhk' | '3bhk' | '4bhk' | 'pg' | 'shared' | 'house'
export type Source = 'magicbricks' | 'squareyards' | 'propertywala' | 'telegram' | 'community' | 'facebook' | 'link'

/** Further facts from the source site. Every key is optional; portals fill different ones. */
export interface ListingDetails {
  floor?: string
  bathrooms?: number
  balconies?: number
  parking?: string
  facing?: string
  flooring?: string
  age?: string
  power?: string
  water?: string
  available?: string
  society?: string
  overlooking?: string
  carpet_sqft?: number
  maintenance?: number
  maintenance_per?: 'month' | 'sqft_month' | 'quarter' | 'year' | 'once'
  amenities?: string[]
  landmarks?: string[]
  photos?: string[]
  society_photos?: string[]
  /** Short labels read from the description, e.g. "No brokerage", "Lock-in 11 months". */
  terms?: string[]
  has?: string[] // facility ids the collector found (see lib/facilities.ts)
}

export interface Listing {
  id?: string
  source: Source
  source_id: string
  source_url: string | null
  kind: Kind
  rent: number
  rent_max: number | null
  deposit: number | null
  area_slug: string | null
  locality: string | null
  lat: number | null
  lng: number | null
  furnishing: 'unfurnished' | 'semi' | 'full' | null
  gender: 'any' | 'male' | 'female' | null
  tenant_pref: 'any' | 'family' | 'bachelors' | null
  poster_kind: 'owner' | 'agent' | 'tenant' | 'operator' | null
  size_sqft: number | null
  food_included?: boolean | null
  title: string
  notes?: string | null
  available_from?: string | null
  posted_at: string | null
  status?: 'active' | 'taken' | 'hidden'
  expires_at?: string
  created_by?: string | null
  report_count?: number
  /** The source gave no usable pin; it sits near the area centre. */
  loc_approx?: boolean
  /** Metres to the nearest metro station, railway station and hospital (null: none within 2 km). */
  metro_m?: number | null
  rail_m?: number | null
  hospital_m?: number | null
  /** When the collector last saw it on the source site. */
  last_seen_at?: string | null
  /** People's own photos (posts made here only), in display order once sorted by position. */
  listing_photos?: { id?: string; path: string; width: number; height: number; position: number }[]
  details?: ListingDetails
}

export const KINDS: { id: Kind; label: string; short: string }[] = [
  { id: 'rk', label: '1 RK', short: 'RK' },
  { id: '1bhk', label: '1 BHK', short: '1 BHK' },
  { id: '2bhk', label: '2 BHK', short: '2 BHK' },
  { id: '3bhk', label: '3 BHK', short: '3 BHK' },
  { id: '4bhk', label: '4+ BHK', short: '4+' },
  { id: 'pg', label: 'PG', short: 'PG' },
  { id: 'shared', label: 'Shared room', short: 'Sharing' },
  { id: 'house', label: 'House', short: 'House' },
]

export const kindLabel = (k: Kind) => KINDS.find((x) => x.id === k)?.label ?? k

export const SOURCE_LABEL: Record<Source, string> = {
  magicbricks: 'Magicbricks',
  squareyards: 'Square Yards',
  propertywala: 'PropertyWala',
  telegram: 'Telegram',
  community: 'Posted here',
  facebook: 'Facebook',
  link: 'Shared link',
}

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })
export const rupees = (n: number) => `₹${inr.format(n)}`

export function daysAgo(iso: string | null): string {
  if (!iso) return ''
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  if (d <= 0) return 'today'
  if (d === 1) return 'yesterday'
  if (d < 30) return `${d} days ago`
  const m = Math.floor(d / 30)
  return m === 1 ? 'a month ago' : `${m} months ago`
}
