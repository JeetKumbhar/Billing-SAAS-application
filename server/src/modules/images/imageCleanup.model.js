import mongoose from 'mongoose'

// PLATFORM job queue: assets that must be deleted from Cloudinary (replaced, removed, rejected or abandoned).
// One row per publicId, so enqueueing twice is harmless. Retried with backoff; never holds secrets.
const schema = new mongoose.Schema(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    publicId: { type: String, required: true, immutable: true },
    reason: { type: String, enum: ['REPLACED', 'REMOVED', 'REJECTED', 'ABANDONED', 'PRODUCT_DELETED'], required: true },
    status: { type: String, enum: ['PENDING', 'DONE', 'FAILED'], default: 'PENDING' },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, required: true },
    lastError: { type: String, default: null, maxlength: 200 },
  },
  { timestamps: true },
)
schema.index({ publicId: 1 }, { unique: true })
schema.index({ status: 1, nextAttemptAt: 1 })

export const ImageCleanup = mongoose.models.ImageCleanup ?? mongoose.model('ImageCleanup', schema)
