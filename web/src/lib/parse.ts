import { matchArea } from './areas'
import type { Kind } from './types'

/** Port of collector/krf/normalize.py parse_free_text, used to prefill a shared post. */
export interface Parsed {
  kind: Kind | null
  rent: number | null
  deposit: number | null
  area_slug: string | null
  gender: 'any' | 'male' | 'female' | null
  furnishing: 'unfurnished' | 'semi' | 'full' | null
}

const KIND_RX: [RegExp, Kind][] = [
  [/\b1\s*rk\b|\bstudio\b|\bone room kitchen\b|\bsingle room\b/i, 'rk'],
  [/\bpg\b|paying guest|\bhostel\b|\bmess\b/i, 'pg'],
  [/flat\s*mate|room\s*mate|sharing|shared|replacement/i, 'shared'],
  [/\b1\s*\.?\s*bhk\b|\bone bhk\b|\b1\s*bed(?:room)?\b/i, '1bhk'],
  [/\b2\s*\.?\s*bhk\b|\btwo bhk\b|\b2\s*bed(?:room)?s?\b/i, '2bhk'],
  [/\b3\s*\.?\s*bhk\b|\bthree bhk\b|\b3\s*bed(?:room)?s?\b/i, '3bhk'],
  [/\b[4-9]\s*\.?\s*bhk\b/i, '4bhk'],
]

const RENT_RX = new RegExp(
  String.raw`(?:rent|rs\.?|inr|₹|price|budget|@)\s*[:\-]?\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k|thousand)?` +
    String.raw`|(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k|thousand)?\s*(?:/-|rs|inr|per month|/month|pm|p\.m\.|monthly|/m\b)` +
    String.raw`|\b(\d{1,3}(?:\.\d)?)\s*(k|thousand)\b(?!\s*(?:sq|ft))`,
  'gi',
)
const DEPOSIT_RX = /(?:deposit|advance|security)[^\n\d]{0,15}(\d[\d,.]*)\s*(k|thousand)?/i

function amount(num: string, suffix?: string): number | null {
  let v = Number(num.replace(/,/g, ''))
  if (!Number.isFinite(v)) return null
  if (suffix || v < 100) v *= 1000
  v = Math.round(v)
  return v >= 1000 && v <= 500000 ? v : null
}

export function gender(text: string): Parsed['gender'] {
  const t = ` ${text.toLowerCase()} `
  const female = /\b(girls?|ladies|lady|female|women|woman)\b/.test(t)
  const male = /\b(boys?|gents|male|men)\b/.test(t)
  if (/\bco[- ]?ed|unisex|\bboth\b/.test(t) || (female && male)) return 'any'
  if (female) return 'female'
  if (male) return 'male'
  return null
}

export function furnishing(text: string): Parsed['furnishing'] {
  const t = text.toLowerCase()
  if (t.includes('semi')) return 'semi'
  if (/unfurnish|non[- ]furnish/.test(t)) return 'unfurnished'
  if (t.includes('furnish')) return 'full'
  return null
}

export function parseFreeText(text: string): Parsed {
  const out: Parsed = { kind: null, rent: null, deposit: null, area_slug: null, gender: null, furnishing: null }
  out.kind = KIND_RX.find(([rx]) => rx.test(text))?.[1] ?? null
  const dep = DEPOSIT_RX.exec(text)
  if (dep) out.deposit = amount(dep[1], dep[2])
  for (const m of text.matchAll(RENT_RX)) {
    if (dep && m.index! >= dep.index && m.index! < dep.index + dep[0].length) continue
    const [num, suf] = m[1] ? [m[1], m[2]] : m[3] ? [m[3], m[4]] : [m[5], m[6]]
    const a = amount(num, suf)
    if (a) {
      out.rent = a
      break
    }
  }
  out.area_slug = matchArea(text)
  out.gender = gender(text)
  out.furnishing = furnishing(text)
  return out
}

/** Pull the first http(s) link out of shared text (apps often put the URL inside `text`). */
export function firstUrl(...parts: (string | null | undefined)[]): string | null {
  for (const p of parts) {
    const m = p?.match(/https?:\/\/[^\s<>"]+/)
    if (m) return m[0]
  }
  return null
}

export function sourceForUrl(url: string | null): 'facebook' | 'link' {
  return url && /(^|\.)(facebook\.com|fb\.com|fb\.watch|m\.facebook\.com)\b/i.test(new URL(url).hostname) ? 'facebook' : 'link'
}
