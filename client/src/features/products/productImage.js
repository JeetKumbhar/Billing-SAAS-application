// Rules for the optional product image. The file itself is kept in browser storage (see imageStore.js);
// the product only holds small metadata: { key, name, type, size } for a user file, or { src, name } for a bundled demo asset.

export const IMAGE_TYPES = { 'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WebP' }
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
export const ACCEPT = Object.keys(IMAGE_TYPES).join(',')

const ascii = (bytes, from, to) => String.fromCharCode(...bytes.slice(from, to))

// Reads the real file signature, so a renamed SVG, script or text file is not accepted as an image.
export function sniffImageType(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes[0] === 0x89 && ascii(bytes, 1, 4) === 'PNG' && bytes[4] === 0x0d && bytes[5] === 0x0a) return 'image/png'
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'image/webp'
  return null
}

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

// Resolves to an error message, or null when the file can be used.
export async function validateImageFile(file) {
  if (!file) return 'Choose an image file.'
  if (!IMAGE_TYPES[file.type]) return 'Unsupported file type. Use a JPEG, PNG or WebP image.'
  if (file.size === 0) return 'This file is empty.'
  if (file.size > MAX_IMAGE_BYTES) return `This image is ${mb(file.size)}. The limit is ${mb(MAX_IMAGE_BYTES)}.`
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  if (sniffImageType(head) !== file.type) return 'This file is not a valid JPEG, PNG or WebP image.'
  return null
}

export const imageMeta = (file, key) => ({ key, name: file.name, type: file.type, size: file.size })

// Checks stored metadata passed to saveProduct. Returns an error message or null.
export function validateImageMeta(image) {
  if (image === null || image === undefined) return null
  if (typeof image !== 'object') return 'Product image is not valid.'
  const hasKey = typeof image.key === 'string' && image.key
  const hasSrc = typeof image.src === 'string' && image.src.startsWith('/')
  if (!hasKey && !hasSrc) return 'Product image is not valid.'
  if (hasKey && (!IMAGE_TYPES[image.type] || !(image.size > 0 && image.size <= MAX_IMAGE_BYTES))) return 'Product image is not valid.'
  return null
}
