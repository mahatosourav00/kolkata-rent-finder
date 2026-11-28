import { describe, expect, it } from 'vitest'
import { monthlyExtras, monthlyMaintenance, moveInCost } from './costs'
import type { ChargeSummary } from './data'
import type { Listing } from './types'

const L = (o: Partial<Listing>): Listing => ({ id: 'x', source: 'magicbricks', kind: '1bhk', rent: 10000, deposit: null, poster_kind: 'agent', details: {}, ...o }) as Listing

describe('money to move in', () => {
  it('adds rent, the listed deposit and maintenance, and estimates a broker’s fee', () => {
    const c = moveInCost(L({ deposit: 20000, details: { maintenance: 1500, maintenance_per: 'month' } }))
    expect(c.lines.map((x) => x.label)).toEqual(['First month’s rent', 'Security deposit', 'Brokerage', 'First month’s maintenance'])
    expect(c.total).toBe(10000 + 20000 + 10000 + 1500)
    expect(c.lines.find((x) => x.label === 'Brokerage')!.estimate).toBe(true)
    expect(c.unknown).toBe(0)
  })
  it('trusts "no brokerage" and an owner post, and leaves an unknown deposit as ask', () => {
    const c = moveInCost(L({ details: { terms: ['No brokerage'] } }))
    expect(c.lines.find((x) => x.label === 'Brokerage')!.amount).toBe(0)
    expect(c.lines.find((x) => x.label === 'Security deposit')!.amount).toBeNull()
    expect(c.unknown).toBe(1)
    expect(moveInCost(L({ poster_kind: 'owner' })).lines.find((x) => x.label === 'Brokerage')!.amount).toBe(0)
  })
  it('reads deposit months and brokerage terms from the description', () => {
    const c = moveInCost(L({ details: { terms: ["Brokerage: one month's rent", "Deposit 2 months' rent"] } }))
    expect(c.lines.find((x) => x.label === 'Security deposit')!.amount).toBe(20000)
    expect(c.lines.find((x) => x.label === 'Brokerage')!.estimate).toBeFalsy()
  })
  it('prefers what visitors were actually asked over a guess', () => {
    const r = { reports: 3, brokerage: 5000, brokerage_n: 3, deposit_months: 3, deposit_n: 2, electricity_rate: 9, electricity_n: 2 } as ChargeSummary
    const c = moveInCost(L({}), r)
    expect(c.lines.find((x) => x.label === 'Brokerage')!.amount).toBe(5000)
    expect(c.lines.find((x) => x.label === 'Security deposit')!.amount).toBe(30000)
    expect(monthlyExtras(L({}), r)).toContain('Electricity at ₹9 per unit (as visitors reported)')
  })
})

describe('maintenance', () => {
  it('turns per-square-foot and yearly charges into a monthly figure', () => {
    expect(monthlyMaintenance(L({ size_sqft: 600, details: { maintenance: 3, maintenance_per: 'sqft_month' } }))).toBe(1800)
    expect(monthlyMaintenance(L({ details: { maintenance: 12000, maintenance_per: 'year' } }))).toBe(1000)
    expect(monthlyMaintenance(L({ details: { terms: ['Maintenance included in rent'] } }))).toBe(0)
  })
})
