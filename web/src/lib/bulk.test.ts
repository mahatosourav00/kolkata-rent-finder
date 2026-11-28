import { describe, expect, it } from 'vitest'
import { readPosts, sameKey, splitPosts } from './bulk'

// Made-up posts in the shape Facebook's group feed has when copied.
const FEED = `Someone One
2d
·
2BHK flat available for rent at Behala Chowrasta, 2nd floor. Rent 12000 per month, 2 months advance. Semi furnished.
All reactions:
4
3 comments
Like
Comment
Share
Someone Two
5h
·
Looking for a 1 BHK near Salt Lake sector 5, budget 10k
Like
Comment
Share
Someone Three
Yesterday at 9:15 PM
·
PG for girls in Jadavpur, near 8B bus stand. Rs 6500 with food.
https://www.facebook.com/groups/123456/posts/987654321/
Like
Comment
Share`

describe('bulk paste', () => {
  it('splits a copied feed into posts and drops the page clutter', () => {
    const posts = splitPosts(FEED)
    expect(posts).toHaveLength(3)
    expect(posts[0]).not.toMatch(/All reactions|^2d$/m)
  })

  it('reads facts, the post link, and spots people asking rather than offering', () => {
    const [flat, ask, pg] = readPosts(FEED)
    expect(flat.parsed).toMatchObject({ kind: '2bhk', rent: 12000, furnishing: 'semi' })
    expect(flat.seeking).toBe(false)
    expect(ask.seeking).toBe(true)
    expect(pg.parsed).toMatchObject({ kind: 'pg', rent: 6500, gender: 'female' })
    expect(pg.url).toBe('https://www.facebook.com/groups/123456/posts/987654321/')
  })

  it('without Facebook markers, splits on blank lines and keeps a post’s paragraphs together', () => {
    const text = '1BHK at Garia, rent 7000\n\nNear the metro, call after 6pm\n\n\n2 BHK in Kasba 15000/-'
    const posts = readPosts(text)
    expect(posts).toHaveLength(2)
    expect(posts[0].text).toContain('call after 6pm')
    expect(posts[1].parsed).toMatchObject({ kind: '2bhk', rent: 15000 })
  })

  it('gives the same room posted twice the same key', () => {
    const [a, b] = readPosts('1BHK at Garia, rent 7000\n\n\n1 BHK Garia 7000/- only')
    expect(sameKey(a.parsed)).not.toBeNull()
    expect(sameKey(a.parsed)).toBe(sameKey(b.parsed))
  })
})
