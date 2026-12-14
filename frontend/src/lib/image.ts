// Pictures are shrunk in the browser before they go to the API: a phone photo is often over
// the 4 MB the API takes (and Vercel's 4.5 MB), and the AI reads a receipt just as well at
// 2000 px. A format the API doesn't take (HEIC from an iPhone) is turned into a JPEG, where
// the browser can decode it.

const MAX_SIDE = 2000
const KEEP_BELOW = 1.5 * 1024 * 1024 // a JPEG, PNG or WebP this small is sent as it is
export const API_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']

/** The file to send: as it is when it is a PDF or already small, else a JPEG of at most 2000 px. */
export async function shrinkImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) return file
  if (API_TYPES.includes(file.type) && file.size <= KEEP_BELOW) return file
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return file // can't decode it here (HEIC in Chrome): the API says which types it takes
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) return file
  ctx.fillStyle = '#fff' // a transparent PNG would turn black as a JPEG
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
  if (!blob) return file
  return new File([blob], file.name.replace(/\.[^.]*$/, '') + '.jpg', { type: 'image/jpeg' })
}
