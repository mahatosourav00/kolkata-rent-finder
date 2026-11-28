/** What moving in is likely to cost, from the listing's own facts and what visitors reported. */
import type { ChargeSummary } from './data'
import { rupees, type Listing } from './types'

export interface CostLine {
  label: string
  amount: number | null // null: not known
  note: string
  estimate?: boolean
}

function monthsIn(terms: string[] | undefined, re: RegExp): number | null {
  for (const t of terms ?? []) {
    const m = t.match(re)
    if (m) return Number(m[1])
  }
  return null
}

/** Maintenance per month, from however the source states it. */
export function monthlyMaintenance(l: Listing): number | null {
  const d = l.details
  if (d?.terms?.includes('Maintenance included in rent')) return 0
  if (!d?.maintenance) return null
  const area = l.size_sqft ?? d.carpet_sqft
  switch (d.maintenance_per) {
    case 'sqft_month':
      return area ? Math.round(d.maintenance * area) : null
    case 'quarter':
      return Math.round(d.maintenance / 3)
    case 'year':
      return Math.round(d.maintenance / 12)
    case 'once':
      return null
    default:
      return d.maintenance
  }
}

const NO_BROKER = 'No brokerage'
const ONE_MONTH = 'Brokerage: one month’s rent'
const HALF_MONTH = 'Brokerage: half a month’s rent'
// The collector writes these with a straight apostrophe; accept both.
const has = (terms: string[] | undefined, label: string) => !!terms?.some((t) => t.replace("'", '’') === label)

export function moveInCost(l: Listing, reported: ChargeSummary | null = null): { lines: CostLine[]; total: number; unknown: number } {
  const terms = l.details?.terms
  const lines: CostLine[] = []
  lines.push({ label: 'First month’s rent', amount: l.rent, note: 'Paid when you move in.' })

  // Deposit: the listing's figure, else months named in the description, else what visitors were asked.
  const depMonths = monthsIn(terms, /^Deposit (\d+) month/)
  if (l.deposit) {
    const m = (l.deposit / l.rent).toFixed(1).replace(/\.0$/, '')
    lines.push({ label: 'Security deposit', amount: l.deposit, note: `As listed, ${m} months’ rent. Refundable when you leave, minus any damage.` })
  } else if (depMonths) {
    lines.push({ label: 'Security deposit', amount: depMonths * l.rent, note: `${depMonths} months’ rent, as the listing says. Refundable.` })
  } else if (reported?.deposit_months != null && reported.deposit_n > 0) {
    const who = `${reported.deposit_n} visitor${reported.deposit_n > 1 ? 's' : ''}`
    lines.push({ label: 'Security deposit', amount: Math.round(reported.deposit_months * l.rent), note: `${reported.deposit_months} months’ rent, as ${who} reported.`, estimate: true })
  } else {
    lines.push({ label: 'Security deposit', amount: null, note: 'Not stated. Ask before you visit.' })
  }

  const owner = l.poster_kind === 'owner' || l.poster_kind === 'tenant'
  if (has(terms, NO_BROKER)) {
    lines.push({ label: 'Brokerage', amount: 0, note: 'The listing says no brokerage.' })
  } else if (reported?.brokerage != null && reported.brokerage_n > 0) {
    const who = reported.brokerage_n > 1 ? `${reported.brokerage_n} visitors were` : '1 visitor was'
    lines.push({ label: 'Brokerage', amount: reported.brokerage, note: `What ${who} asked to pay.` })
  } else if (has(terms, ONE_MONTH)) {
    lines.push({ label: 'Brokerage', amount: l.rent, note: 'One month’s rent, as the listing says.' })
  } else if (has(terms, HALF_MONTH)) {
    lines.push({ label: 'Brokerage', amount: Math.round(l.rent / 2), note: 'Half a month’s rent, as the listing says.' })
  } else if (owner) {
    lines.push({ label: 'Brokerage', amount: 0, note: 'Posted by the owner, so there should be none. Don’t pay a broker who turns up.' })
  } else if (l.poster_kind === 'agent') {
    lines.push({ label: 'Brokerage', amount: l.rent, note: 'Not stated. Kolkata brokers commonly ask about one month’s rent; agree the amount before you visit.', estimate: true })
  } else {
    lines.push({ label: 'Brokerage', amount: null, note: 'Not stated. Ask whether a broker is involved.' })
  }

  const maint = monthlyMaintenance(l)
  if (maint != null) lines.push({ label: 'First month’s maintenance', amount: maint, note: maint === 0 ? 'Included in the rent.' : `${rupees(maint)} a month, as listed.` })

  const known = lines.filter((x) => x.amount != null)
  return { lines, total: known.reduce((n, x) => n + (x.amount ?? 0), 0), unknown: lines.length - known.length }
}

/** Running costs a month on top of rent, where known. */
export function monthlyExtras(l: Listing, reported: ChargeSummary | null = null): string[] {
  const out: string[] = []
  const maint = monthlyMaintenance(l)
  if (maint) out.push(`Maintenance ${rupees(maint)} a month`)
  const unit = l.details?.terms?.find((t) => t.startsWith('Electricity ₹'))
  if (unit) out.push(unit.replace('Electricity', 'Electricity at'))
  else if (reported?.electricity_rate != null) out.push(`Electricity at ₹${reported.electricity_rate} per unit (as visitors reported)`)
  else if (l.details?.terms?.includes('Electricity bill extra')) out.push('Electricity bill paid separately')
  const lock = l.details?.terms?.find((t) => t.startsWith('Lock-in'))
  if (lock) out.push(lock)
  else if (reported?.lock_in_months != null) out.push(`Lock-in ${reported.lock_in_months} months (as visitors reported)`)
  const notice = l.details?.terms?.find((t) => t.endsWith('notice'))
  if (notice) out.push(notice)
  return out
}
