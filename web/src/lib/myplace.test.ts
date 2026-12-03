import { describe, expect, it } from 'vitest'
import { inCity, isShortMapLink, parseLocation } from './myplace'

const near = (a: { lat: number; lng: number } | null, lat: number, lng: number) => {
  expect(a).not.toBeNull()
  expect(a!.lat).toBeCloseTo(lat, 5)
  expect(a!.lng).toBeCloseTo(lng, 5)
}

describe('parseLocation', () => {
  it('reads plain coordinates in common shapes', () => {
    near(parseLocation('22.5726, 88.3639'), 22.5726, 88.3639)
    near(parseLocation('22.5726,88.3639'), 22.5726, 88.3639)
    near(parseLocation('22.5726 88.3639'), 22.5726, 88.3639)
    near(parseLocation('22.5726° N, 88.3639° E'), 22.5726, 88.3639)
    near(parseLocation('22.5726N 88.3639E'), 22.5726, 88.3639)
    near(parseLocation('22.5726 S, 88.3639 W'), -22.5726, -88.3639)
  })
  it('prefers the place over the viewport in Google links', () => {
    const u = 'https://www.google.com/maps/place/Salt+Lake/@22.58,88.40,15z/data=!4m5!3m4!1s0x0:0x1!8m2!3d22.5701!4d88.4312'
    near(parseLocation(u), 22.5701, 88.4312)
  })
  it('reads the @ viewport when there is nothing better', () => {
    near(parseLocation('https://www.google.com/maps/@22.5726,88.3639,14z'), 22.5726, 88.3639)
  })
  it('reads query-style Google and Apple links', () => {
    near(parseLocation('https://www.google.com/maps?q=22.5726,88.3639'), 22.5726, 88.3639)
    near(parseLocation('https://www.google.com/maps/search/?api=1&query=22.5726%2C88.3639'), 22.5726, 88.3639)
    near(parseLocation('https://www.google.com/maps/dir/?api=1&destination=22.5726,88.3639'), 22.5726, 88.3639)
    near(parseLocation('https://maps.google.com/?daddr=22.5726,88.3639'), 22.5726, 88.3639)
    near(parseLocation('https://maps.google.com/?ll=22.5726,88.3639&z=14'), 22.5726, 88.3639)
    near(parseLocation('https://maps.apple.com/?ll=22.5726,88.3639'), 22.5726, 88.3639)
    near(parseLocation('https://maps.apple.com/?q=22.5726,88.3639'), 22.5726, 88.3639)
  })
  it('reads OpenStreetMap links', () => {
    near(parseLocation('https://www.openstreetmap.org/#map=17/22.5726/88.3639'), 22.5726, 88.3639)
    near(parseLocation('https://www.openstreetmap.org/?mlat=22.5726&mlon=88.3639#map=16/22.5/88.3'), 22.5726, 88.3639)
  })
  it('returns null for things that are not a point', () => {
    expect(parseLocation('')).toBeNull()
    expect(parseLocation('Sector V, Salt Lake')).toBeNull()
    expect(parseLocation('https://www.google.com/maps?q=Salt+Lake')).toBeNull()
    expect(parseLocation('95, 88')).toBeNull()
    expect(parseLocation('12345')).toBeNull()
  })
})

describe('city box and short links', () => {
  it('knows what is inside Kolkata', () => {
    expect(inCity(22.5726, 88.3639)).toBe(true)
    expect(inCity(12.97, 77.59)).toBe(false)
  })
  it('spots short map links', () => {
    expect(isShortMapLink('https://maps.app.goo.gl/abc123')).toBe(true)
    expect(isShortMapLink('goo.gl/maps/xyz')).toBe(true)
    expect(isShortMapLink('https://www.google.com/maps?q=1,2')).toBe(false)
  })
})
