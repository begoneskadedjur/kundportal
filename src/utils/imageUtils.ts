/**
 * Komprimerar en bild till WebP (max 1920 px). Safari kan inte skapa WebP från
 * en canvas och ger då en okomprimerad PNG på 4–5 MB; i så fall kodas bilden
 * om till JPEG. Kan bilden inte läsas alls (t.ex. HEIC i Chrome) returneras
 * originalfilen oförändrad.
 */
export async function compressToWebP(
  file: File,
  options?: { maxDimension?: number; quality?: number }
): Promise<Blob> {
  const maxDim = options?.maxDimension ?? 1920
  const quality = options?.quality ?? 0.82

  if (file.size < 300_000) return file

  return new Promise((resolve) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      URL.revokeObjectURL(url)
      let { width, height } = img
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = (height / width) * maxDim
          width = maxDim
        } else {
          width = (width / height) * maxDim
          height = maxDim
        }
      }
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(width)
      canvas.height = Math.round(height)
      const ctx = canvas.getContext('2d')
      if (!ctx) { resolve(file); return }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      canvas.toBlob(
        (blob) => {
          if (blob && blob.type === 'image/webp') { resolve(blob); return }
          // Webbläsaren saknar WebP-kodare (Safari): JPEG i stället för PNG
          canvas.toBlob((jpeg) => resolve(jpeg ?? blob ?? file), 'image/jpeg', quality)
        },
        'image/webp',
        quality
      )
    }
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file) }
    img.src = url
  })
}

/** Största originalbild som tas emot innan den komprimeras. */
export const MAX_RAW_PHOTO_SIZE = 30 * 1024 * 1024

const BILDANDELSER = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif']

function filandelse(namn: string): string {
  return namn.split('.').pop()?.toLowerCase() ?? ''
}

/**
 * Är filen en bild? Vissa telefoner lämnar file.type tomt för HEIC,
 * därför godtas även filändelsen.
 */
export function isImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true
  return BILDANDELSER.includes(filandelse(file.name))
}

function arHeic(file: File): boolean {
  return /hei[cf]/i.test(file.type) || ['heic', 'heif'].includes(filandelse(file.name))
}

const ANDELSE_FOR_TYP: Record<string, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/heic': 'heic',
  'image/heif': 'heif'
}

/**
 * Gör en vald bild klar för uppladdning: komprimerar och tar fram rätt
 * innehållstyp och filändelse för det som faktiskt laddas upp.
 * Kastar ett begripligt fel om en HEIC-bild inte kan läsas av webbläsaren.
 */
export async function prepareImageUpload(
  file: File
): Promise<{ blob: Blob; contentType: string; extension: string }> {
  const blob = await compressToWebP(file)

  // Originalet kom tillbaka och är HEIC: webbläsaren kunde inte läsa bilden,
  // och en HEIC-fil går inte att visa i portalen utanför Safari.
  if (blob === file && arHeic(file) && file.size >= 300_000) {
    throw new Error('Bilden är i formatet HEIC som den här webbläsaren inte kan läsa. Ta bilden med kameran i portalen eller välj en JPG-bild.')
  }

  // Lagringsplatserna tar emot image/heic men inte image/heif
  const typ = blob.type || (arHeic(file) ? 'image/heic' : 'image/jpeg')
  const contentType = typ === 'image/heif' ? 'image/heic' : typ
  const extension = ANDELSE_FOR_TYP[contentType] ?? (filandelse(file.name) || 'jpg')
  return { blob, contentType, extension }
}
