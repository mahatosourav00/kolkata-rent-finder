/**
 * Photos for people's own posts. Each photo is shrunk on the phone before upload: at most
 * 1600 px on the long side, re-encoded as WebP (or JPEG). Re-encoding through a canvas
 * keeps only the pixels, so hidden data such as the GPS location the camera saved is dropped.
 */
import { supabase } from './data'

export interface Photo {
  id?: string
  path: string
  width: number
  height: number
  position: number
}

export interface Shrunk {
  blob: Blob
  width: number
  height: number
  url: string // local preview, revoke when done
}

export const MAX_PHOTOS = 6
const MAX_EDGE = 1600
const MAX_BYTES = 1_000_000
const BUCKET = 'listing-photos'

export function fitWithin(w: number, h: number, edge = MAX_EDGE): { width: number; height: number } {
  const k = Math.min(1, edge / Math.max(w, h))
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) }
}

function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

export async function shrink(file: File): Promise<Shrunk> {
  if (!file.type.startsWith('image/')) throw new Error(`${file.name} isn’t a photo.`)
  // `from-image` turns sideways phone photos the right way up before the data is dropped.
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error(`${file.name} couldn’t be read. Try a JPEG or PNG photo.`)
  })
  const { width, height } = fitWithin(bmp.width, bmp.height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, width, height)
  bmp.close()
  let blob: Blob | null = null
  for (const q of [0.82, 0.7, 0.55]) {
    blob = await encode(canvas, 'image/webp', q)
    // Older Safari can't write WebP and quietly returns PNG; use JPEG there.
    if (!blob || blob.type !== 'image/webp') blob = await encode(canvas, 'image/jpeg', q)
    if (blob && blob.size <= MAX_BYTES) break
  }
  if (!blob || blob.size > MAX_BYTES) throw new Error(`${file.name} is too detailed to send. Try another photo.`)
  return { blob, width, height, url: URL.createObjectURL(blob) }
}

/** Full URL for a stored photo (sample data may already hold a URL). */
export function photoUrl(path: string): string {
  if (/^(https?:)?\//.test(path)) return path
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined
  return `${base}/storage/v1/object/public/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`
}

export async function uploadPhotos(listingId: string, photos: Shrunk[], start = 0): Promise<void> {
  const { data: u } = await supabase!.auth.getUser()
  const uid = u.user!.id
  for (const [i, p] of photos.entries()) {
    const ext = p.blob.type === 'image/webp' ? 'webp' : 'jpg'
    const path = `${uid}/${listingId}/${crypto.randomUUID()}.${ext}`
    const up = await supabase!.storage.from(BUCKET).upload(path, p.blob, { contentType: p.blob.type, cacheControl: '31536000', upsert: false })
    if (up.error) throw new Error(`Photo ${i + 1} didn’t upload: ${up.error.message}`)
    const { error } = await supabase!.from('listing_photos').insert({ listing_id: listingId, path, width: p.width, height: p.height, position: start + i })
    if (error) {
      await supabase!.storage.from(BUCKET).remove([path])
      throw new Error(error.message.includes('at most 6') ? 'A listing can have at most 6 photos.' : error.message)
    }
  }
}

export async function removePhoto(p: Photo): Promise<void> {
  const { error } = await supabase!.from('listing_photos').delete().eq('path', p.path)
  if (error) throw error
  await supabase!.storage.from(BUCKET).remove([p.path])
}

/** Before deleting a post, remove its files too (the database rows go with the post). */
export async function removeListingPhotos(photos: Photo[] | undefined): Promise<void> {
  if (!photos?.length) return
  await supabase!.storage.from(BUCKET).remove(photos.map((p) => p.path))
}
