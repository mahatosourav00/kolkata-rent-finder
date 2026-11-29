/** Extra facts worked out from our own data: is the price fair, is this a repeat post. */
import { useEffect, useState } from 'react'
import { areaName } from './areas'
import { rentStatsMap, type RentStat } from './data'
import { MIN_COMPARE, ODD_RATIO } from './score'
import { kindLabel, rupees, type Listing } from './types'

export function useRentStats(): Map<string, RentStat> | null {
  const [m, setM] = useState<Map<string, RentStat> | null>(null)
  useEffect(() => {
    let live = true
    rentStatsMap().then((x) => live && setM(x))
    return () => {
      live = false
    }
  }, [])
  return m
}

export { MIN_COMPARE, ODD_RATIO }

export interface PriceCheck {
  tone: 'below' | 'typical' | 'above' | 'odd'
  short: string
  long: string
}

/** Compare with the middle rent of the same type in the same area. */
export function priceCheck(l: Listing, all: Map<string, RentStat> | null): PriceCheck | null {
  if (!all || !l.area_slug) return null
  const s = all.get(`${l.area_slug}|${l.kind}`)
  if (!s || s.listings < MIN_COMPARE) return null
  const diff = l.rent - s.median
  const pct = diff / s.median
  const where = `${kindLabel(l.kind)} in ${areaName(l.area_slug) ?? 'this area'}`
  const basis = `The middle rent of ${s.listings} current ${where} listings is ${rupees(s.median)}; most are between ${rupees(s.p25)} and ${rupees(s.p75)}.`
  if (l.rent >= s.median * ODD_RATIO || l.rent * ODD_RATIO <= s.median)
    return {
      tone: 'odd',
      short: 'Check this price',
      long: `${basis} This rent is far from that, so it may be a typo or a sale price. Confirm the rent with the poster before you go.`,
    }
  if (Math.abs(pct) < 0.08) return { tone: 'typical', short: 'Typical price', long: `About the usual rent for a ${where}. ${basis}` }
  const amount = rupees(Math.round(Math.abs(diff) / 500) * 500 || Math.abs(diff))
  if (diff < 0) return { tone: 'below', short: `${amount} below typical`, long: `${basis} Ask why it’s cheaper: size, furnishing or condition can explain it.` }
  return { tone: 'above', short: `${amount} above typical`, long: `${basis} Size or furnishing may explain it, or there may be room to bargain.` }
}

/** "3 hours ago", "2 days ago". */
export function ago(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null
  const mins = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000))
  if (mins < 60) return mins <= 1 ? 'just now' : `${mins} minutes ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return hours === 1 ? 'an hour ago' : `${hours} hours ago`
  const days = Math.round(hours / 24)
  return days === 1 ? 'yesterday' : `${days} days ago`
}

/**
 * The same flat is often posted several times (by the owner and by brokers, or on two
 * sites). Treat posts as repeats when type, rent and area match, the size matches or is
 * missing on one side, and the pins are within 300 m. Keeps the newest as the main one.
 */
export function groupRepeats(rows: Listing[]): { main: Listing; repeats: Listing[] }[] {
  const out: { main: Listing; repeats: Listing[] }[] = []
  const byKey = new Map<string, { main: Listing; repeats: Listing[] }[]>()
  for (const l of rows) {
    const key = `${l.kind}|${l.rent}|${l.area_slug ?? ''}`
    const candidates = byKey.get(key) ?? []
    const hit = candidates.find((g) => sameFlat(g.main, l))
    if (hit) hit.repeats.push(l)
    else {
      const g = { main: l, repeats: [] as Listing[] }
      candidates.push(g)
      byKey.set(key, candidates)
      out.push(g)
    }
  }
  return out
}

function sameFlat(a: Listing, b: Listing): boolean {
  if (a.size_sqft && b.size_sqft && Math.abs(a.size_sqft - b.size_sqft) > Math.max(a.size_sqft, b.size_sqft) * 0.05) return false
  if (a.furnishing && b.furnishing && a.furnishing !== b.furnishing) return false
  // Approximate pins are spread around the area centre on purpose, so distance says nothing.
  if (!a.loc_approx && !b.loc_approx && a.lat != null && b.lat != null && a.lng != null && b.lng != null) {
    const dy = (a.lat - b.lat) * 111_320
    const dx = (a.lng - b.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180)
    if (Math.hypot(dx, dy) > 300) return false
  }
  return true
}
