import { v2 as cloudinary } from 'cloudinary'

export const IMAGE_RULES = Object.freeze({
  formats: ['jpg', 'jpeg', 'png', 'webp'],
  uploadFormats: 'jpg,png,webp',
  maxBytes: 2 * 1024 * 1024,
  maxDimension: 4000,
  intentTtlMs: 10 * 60_000,
  maxPendingPerProduct: 3,
})

export const productFolder = (businessId, productId) => `businesses/${businessId}/products/${productId}`
export const deliveryPrefix = (cloudName) => `https://res.cloudinary.com/${cloudName}/image/upload/`

// The only module that talks to Cloudinary. Credentials stay inside this closure: they are never returned,
// logged or put in an error message. Every method takes a publicId the SERVER generated and stored.
export function createCloudinaryClient({ cloudName, apiKey, apiSecret }) {
  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true })
  const notFound = (err) => err?.http_code === 404 || err?.error?.http_code === 404
  return {
    cloudName,
    // Returns what the browser must send to Cloudinary. The signature covers folder, public_id, timestamp and formats.
    signUpload({ folder, publicId, timestamp }) {
      const params = { allowed_formats: IMAGE_RULES.uploadFormats, folder, public_id: publicId, timestamp }
      return {
        url: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
        fields: { ...params, api_key: apiKey, signature: cloudinary.utils.api_sign_request(params, apiSecret) },
      }
    },
    async getResource(publicId) {
      try {
        const r = await cloudinary.api.resource(publicId, { resource_type: 'image', type: 'upload' })
        return { publicId: r.public_id, resourceType: r.resource_type, type: r.type, format: r.format, bytes: r.bytes, width: r.width, height: r.height, secureUrl: r.secure_url, version: r.version }
      } catch (err) {
        if (notFound(err)) return null
        throw new Error('Image service lookup failed.')
      }
    },
    // 'ok' | 'not found'. Already-gone counts as success so deletion is idempotent.
    async deleteResource(publicId) {
      try {
        const r = await cloudinary.uploader.destroy(publicId, { resource_type: 'image', type: 'upload', invalidate: true })
        return r.result === 'ok' || r.result === 'not found' ? 'ok' : 'failed'
      } catch {
        throw new Error('Image service delete failed.')
      }
    },
  }
}
