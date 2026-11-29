/**
 * Shortlist: listings the person hearted, kept on their phone (a copy of each, so the
 * list still shows after a listing expires). No account needed.
 */
import { useSyncExternalStore } from 'react'
import type { Listing } from './types'

const KEY = 'krf-saved'
const MAX = 60
const listeners = new Set<() => void>()
let cached: Listing[] | null = null

function read(): Listing[] {
  if (cached) return cached
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    cached = Array.isArray(v) ? v.filter((x) => x && typeof x.id === 'string') : []
  } catch {
    cached = []
  }
  return cached!
}

function write(list: Listing[]) {
  cached = list
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    /* private mode or full: kept for this visit only */
  }
  listeners.forEach((cb) => cb())
}

export function useSaved(): Listing[] {
  return useSyncExternalStore((cb) => {
    listeners.add(cb)
    return () => listeners.delete(cb)
  }, read)
}

export function isSaved(list: Listing[], id: string | undefined) {
  return !!id && list.some((x) => x.id === id)
}

export function toggleSaved(l: Listing) {
  if (!l.id) return
  const list = read()
  if (isSaved(list, l.id)) write(list.filter((x) => x.id !== l.id))
  else write([{ ...l, saved_at: new Date().toISOString() } as Listing, ...list].slice(0, MAX))
}

export function removeSaved(id: string) {
  write(read().filter((x) => x.id !== id))
}

/** Add several at once (a list someone shared), skipping ones already saved. */
export function saveAll(ls: Listing[]) {
  const list = read()
  const fresh = ls.filter((l) => l.id && !isSaved(list, l.id)).map((l) => ({ ...l, saved_at: new Date().toISOString() }) as Listing)
  if (fresh.length) write([...fresh, ...list].slice(0, MAX))
}
