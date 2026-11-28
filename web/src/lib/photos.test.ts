import { describe, expect, it } from 'vitest'
import { fitWithin, photoUrl } from './photos'

describe('photo sizing', () => {
  it('shrinks the long side to 1600 and keeps the shape', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 })
    expect(fitWithin(3024, 4032)).toEqual({ width: 1200, height: 1600 })
  })
  it('never enlarges small photos', () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 })
  })
})

describe('photo links', () => {
  it('leaves full URLs and site paths alone', () => {
    expect(photoUrl('https://x.test/a.webp')).toBe('https://x.test/a.webp')
    expect(photoUrl('/icon-512.png')).toBe('/icon-512.png')
  })
  it('points stored paths at the public bucket', () => {
    expect(photoUrl('u1/l1/p 1.webp')).toMatch(/\/storage\/v1\/object\/public\/listing-photos\/u1\/l1\/p%201\.webp$/)
  })
})
