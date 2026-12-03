import { describe, expect, it } from 'vitest'
import { allowedExpand, inBoxes, roundPoint, validPoint } from '../../../functions/api/[[path]]'

describe('routing proxy checks', () => {
  it('accepts only real points inside the city box', () => {
    expect(validPoint([22.57, 88.36])).toBe(true)
    expect(validPoint([22.57])).toBe(false)
    expect(validPoint(['a', 'b'])).toBe(false)
    expect(inBoxes([22.57, 88.36])).toBe(true)
    expect(inBoxes([12.97, 77.59])).toBe(false)
  })
  it('rounds the origin to about 100 m', () => {
    expect(roundPoint([22.57264, 88.36391])).toEqual([22.573, 88.364])
  })
  it('expands only Google Maps short links over https', () => {
    expect(allowedExpand('https://maps.app.goo.gl/abc')?.hostname).toBe('maps.app.goo.gl')
    expect(allowedExpand('https://goo.gl/maps/xyz')).not.toBeNull()
    expect(allowedExpand('https://goo.gl/other')).toBeNull()
    expect(allowedExpand('http://maps.app.goo.gl/abc')).toBeNull()
    expect(allowedExpand('https://evil.example/maps.app.goo.gl')).toBeNull()
    expect(allowedExpand('https://169.254.169.254/')).toBeNull()
  })
})
