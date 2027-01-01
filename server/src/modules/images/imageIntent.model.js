import mongoose from 'mongoose'

// PLATFORM job collection (not tenant-owned): the expiry sweep must look across businesses, so it does not use
// tenantPlugin. Every lookup made for a request goes through images.repository.js, which pins businessId.
const schema = new mongoose.Schema(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    productId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    publicId: { type: String, required: true, immutable: true },
    folder: { type: String, required: true, immutable: true },
    status: { type: String, enum: ['PENDING', 'USED', 'FAILED', 'EXPIRED'], default: 'PENDING' },
    expiresAt: { type: Date, required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
)
schema.index({ businessId: 1, publicId: 1 }, { unique: true })
schema.index({ status: 1, expiresAt: 1 })
schema.index({ businessId: 1, productId: 1, status: 1 })

export const ImageUploadIntent = mongoose.models.ImageUploadIntent ?? mongoose.model('ImageUploadIntent', schema)
