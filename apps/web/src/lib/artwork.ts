// Release artwork, resized in the browser before upload: a 1200 px square
// for the smart link page and a 600 px one for link previews. The full
// 3000 px file you deliver to Symphonic stays with you.
import { db } from './supabase'

/** Center-crops to a square and resizes to a JPEG `size` pixels wide. */
export async function squareJpeg(file: Blob, size: number, quality = 0.86): Promise<{ blob: Blob; source: number }> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('That file can’t be read as an image. Use a JPG or PNG.')
  }
  const side = Math.min(bitmap.width, bitmap.height)
  const out = Math.min(size, side)
  const canvas = document.createElement('canvas')
  canvas.width = out
  canvas.height = out
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser can’t resize images.')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, out, out)
  bitmap.close()
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The image couldn’t be resized.'))), 'image/jpeg', quality),
  )
  return { blob, source: side }
}

export function artworkPublicUrl(path: string | null | undefined): string | null {
  return path ? db().storage.from('artwork').getPublicUrl(path).data.publicUrl : null
}
