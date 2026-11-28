/**
 * Split text copied from a Facebook group or page (many posts at once) into separate posts,
 * and read the facts out of each. Nothing here leaves the browser: only the facts a person
 * checks and saves are stored, never the post text, names or numbers.
 */
import { parseFreeText, type Parsed } from './parse'

/** Lines Facebook puts around and between posts. A line like "Like" or "All reactions" ends a post. */
const END = /^(like|comment|share|send|reply|all reactions:?|write a (public )?comment\W*|most relevant|view more comments|view \d+ more comments?)$/i
const NOISE =
  /^(follow|join|message|see more|see less|see translation|top fan|admin|author|moderator|facebook|·|\.\.\.|…|\d+|\d+ (comments?|shares?|reactions?)|\d+\s*[smhdw]|just now|yesterday( at .*)?|edited|anonymous member|\d{1,2} (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*( at .*)?)$/i

/** Someone asking for a place, not offering one. */
const SEEKING = /\b(looking for|need(ed)? (a |an )?(room|flat|pg|1|2|3|rk|bhk)|requirement|required|wanted|searching for|in search of|anyone (has|having|know))\b/i
const OFFERING = /\b(available|for rent|to let|to-let|vacant|rent out|vacancy)\b/i

const FB_POST = /https?:\/\/(?:www\.|m\.|web\.)?facebook\.com\/[^\s<>"]*(?:\/posts\/|\/permalink\/|story_fbid=|\/p\/)[^\s<>"]*/i

export interface Found {
  /** The post as pasted, shown only on this screen to help the person check it. */
  text: string
  url: string | null
  parsed: Parsed
  seeking: boolean
}

export function splitPosts(raw: string): string[] {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim())
  const hasMarkers = lines.some((l) => END.test(l))
  const chunks: string[] = []
  let cur: string[] = []
  let blanks = 0
  const close = () => {
    const t = cur.join('\n').trim()
    if (t) chunks.push(t)
    cur = []
  }
  for (const l of lines) {
    if (!l) {
      blanks++
      // Without Facebook's own markers, a blank line is the only hint a post ended.
      if (!hasMarkers || blanks >= 2) close()
      continue
    }
    blanks = 0
    if (END.test(l)) {
      close()
      continue
    }
    if (NOISE.test(l)) continue
    cur.push(l)
  }
  close()
  if (hasMarkers) return chunks
  // Split on blank lines, a post's later paragraphs come out as their own chunks.
  // A chunk that names no kind of place belongs to the post before it.
  const posts: string[] = []
  for (const c of chunks) {
    const p = parseFreeText(c)
    if (posts.length && !p.kind) posts[posts.length - 1] += '\n' + c
    else posts.push(c)
  }
  return posts
}

export function readPosts(raw: string): Found[] {
  return splitPosts(raw)
    .map((text) => {
      const parsed = parseFreeText(text)
      return {
        text,
        url: text.match(FB_POST)?.[0] ?? null,
        parsed,
        seeking: SEEKING.test(text) && !OFFERING.test(text),
      }
    })
    .filter((f) => f.parsed.kind || f.parsed.rent) // greetings, rules posts and the like
}

/** Key for spotting the same room posted twice in one paste. */
export const sameKey = (p: Parsed) => (p.kind && p.rent && p.area_slug ? `${p.kind}|${p.rent}|${p.area_slug}` : null)
