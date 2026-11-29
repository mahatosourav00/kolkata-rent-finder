import { areaName } from './areas'
import type { RentStat } from './data'
import { scoreOf } from './score'
import { kindLabel, SOURCE_LABEL, type Listing } from './types'

const cell = (v: unknown) => {
  const s = v == null ? '' : String(v)
  // Quote anything with commas, quotes or new lines; and stop spreadsheet formulas from running.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

/** The listings as a CSV a spreadsheet opens: one row each, with the score and a link back. */
export function toCsv(rows: Listing[], stats: Map<string, RentStat> | null): string {
  const head = ['Type', 'Rent', 'Area', 'Locality', 'Size (sq ft)', 'Furniture', 'Posted by', 'Metro (m)', 'Railway (m)', 'Hospital (m)', 'Score', 'Posted', 'Site', 'Link']
  const lines = rows.map((l) => [
    kindLabel(l.kind),
    l.rent,
    areaName(l.area_slug) ?? '',
    l.locality ?? '',
    l.size_sqft ?? '',
    l.furnishing ?? '',
    l.poster_kind ?? '',
    l.metro_m ?? '',
    l.rail_m ?? '',
    l.hospital_m ?? '',
    scoreOf(l, stats).total,
    l.posted_at?.slice(0, 10) ?? '',
    SOURCE_LABEL[l.source] ?? l.source,
    l.source_url ?? '',
  ])
  return [head, ...lines].map((r) => r.map(cell).join(',')).join('\r\n')
}

export function downloadCsv(name: string, csv: string) {
  // A byte-order mark so Excel reads the ₹ and Bengali names correctly.
  const url = URL.createObjectURL(new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
