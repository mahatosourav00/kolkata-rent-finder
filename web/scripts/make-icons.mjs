// Writes the PWA icons: the wordmark's red square on paper. No dependencies.
// Colours are the sRGB equivalents of --color-paper and --color-mark (src/tokens.css).
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

const PAPER = [248, 246, 242]
const MARK = [217, 45, 32]
const FIELD = [31, 63, 184]

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const c = Buffer.alloc(4)
  c.writeUInt32BE(crc(td))
  return Buffer.concat([len, td, c])
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 3 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel(x / size, y / size)
      const i = y * (size * 3 + 1) + 1 + x * 3
      raw[i] = r; raw[i + 1] = g; raw[i + 2] = b
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

// A red square over an ultramarine band: the app's two flat colours.
const icon = (inset) => (x, y) => {
  if (x >= inset && x < 1 - inset && y >= inset && y < 0.5) return MARK
  if (y >= 0.5 && y < 1 - inset && x >= inset && x < 1 - inset) return FIELD
  return PAPER
}
const out = new URL('../public/', import.meta.url)
writeFileSync(new URL('icon-192.png', out), png(192, icon(0.14)))
writeFileSync(new URL('icon-512.png', out), png(512, icon(0.14)))
writeFileSync(new URL('icon-maskable.png', out), png(512, icon(0.24)))
writeFileSync(
  new URL('favicon.svg', out),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="rgb(${PAPER})"/><rect x="5" y="5" width="22" height="11" fill="rgb(${MARK})"/><rect x="5" y="16" width="22" height="11" fill="rgb(${FIELD})"/></svg>\n`,
)
console.log('icons written')
