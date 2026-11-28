/**
 * Photos from the portals are shown straight from their own servers (never copied or
 * stored here), credited, and can be switched off per site without a code change:
 * set VITE_PORTAL_PHOTOS_OFF=magicbricks (or "magicbricks,squareyards,propertywala") in Cloudflare Pages
 * and redeploy, for example if a portal asks us to stop.
 */
import { photoUrl } from './photos'
import { SOURCE_LABEL, type Listing } from './types'

const OFF = new Set(
  String(import.meta.env.VITE_PORTAL_PHOTOS_OFF ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
)

const ALLOWED: Record<string, string> = {
  magicbricks: 'https://img.staticmb.com/',
  squareyards: 'https://img.squareyards.com/',
  propertywala: 'https://files.propertywala.com/',
}

export interface GalleryItem {
  src: string
  width?: number
  height?: number
  group: 'flat' | 'society'
}

export interface Gallery {
  items: GalleryItem[]
  credit: string | null // e.g. "Magicbricks"; null for the poster's own uploads
}

export function galleryFor(l: Listing): Gallery | null {
  const own = [...(l.listing_photos ?? [])].sort((a, b) => a.position - b.position)
  if (own.length) return { items: own.map((p) => ({ src: photoUrl(p.path), width: p.width, height: p.height, group: 'flat' })), credit: null }
  const prefix = ALLOWED[l.source]
  if (!prefix || OFF.has(l.source)) return null
  const ok = (u: string) => typeof u === 'string' && u.startsWith(prefix)
  const items: GalleryItem[] = [
    ...(l.details?.photos ?? []).filter(ok).map((src) => ({ src, group: 'flat' as const })),
    ...(l.details?.society_photos ?? []).filter(ok).map((src) => ({ src, group: 'society' as const })),
  ]
  return items.length ? { items, credit: SOURCE_LABEL[l.source] } : null
}

/** First photo for a listing row, if any. */
export function thumbFor(l: Listing): string | null {
  return galleryFor(l)?.items[0]?.src ?? null
}
