import { describe, expect, it } from 'vitest'
import { firstUrl, parseFreeText, sourceForUrl } from './parse'

describe('parseFreeText (same cases as the collector)', () => {
  it.each([
    ['1 RK near Sec V 6k only, girls preferred', 'rk', 6000, 'sector-v'],
    ['2bhk behala 12000 per month, deposit 24000', '2bhk', 12000, 'behala'],
    ['Looking for a flatmate in Salt Lake. Rent Rs 7,500', 'shared', 7500, 'salt-lake'],
    ['Boys PG in Garia with food @ 5500/-', 'pg', 5500, 'garia'],
    ['3 BHK semi furnished Rajarhat rent 25k', '3bhk', 25000, 'rajarhat'],
  ])('%s', (text, kind, rent, area) => {
    const p = parseFreeText(text)
    expect([p.kind, p.rent, p.area_slug]).toEqual([kind, rent, area])
  })

  it('keeps the deposit apart from the rent', () => {
    const p = parseFreeText('1BHK Kasba. Advance 30000. Rent 9000')
    expect(p.rent).toBe(9000)
    expect(p.deposit).toBe(30000)
  })

  it('reads gender and furnishing', () => {
    const p = parseFreeText('Fully furnished room for working ladies in Dum Dum')
    expect(p.gender).toBe('female')
    expect(p.furnishing).toBe('full')
  })
})

describe('shared links', () => {
  it('finds the URL inside shared text', () => {
    expect(firstUrl(null, 'Look at this https://www.facebook.com/groups/123/posts/456 ok')).toBe(
      'https://www.facebook.com/groups/123/posts/456',
    )
  })
  it('labels Facebook links', () => {
    expect(sourceForUrl('https://m.facebook.com/story.php?id=1')).toBe('facebook')
    expect(sourceForUrl('https://www.magicbricks.com/x')).toBe('link')
  })
})
