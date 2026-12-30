import mongoose from 'mongoose'

const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, lowercase: true, trim: true },
    mobile: { type: String, trim: true },
    passwordHash: { type: String, required: true, select: false },
    platformRole: { type: String, enum: ['NONE', 'ADMIN'], default: 'NONE' },
    status: { type: String, enum: ['ACTIVE', 'DISABLED'], default: 'ACTIVE' },
    sessionVersion: { type: Number, default: 0 },
    failedLogins: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    mustChangePassword: { type: Boolean, default: false },
    disabledAt: { type: Date, default: null },
    disabledReason: { type: String, default: null },
    schemaVersion: { type: Number, default: 1 },
  },
  { timestamps: true },
)

schema.index({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } })
schema.index({ mobile: 1 }, { unique: true, partialFilterExpression: { mobile: { $type: 'string' } } })
schema.index({ status: 1 })
schema.pre('validate', function requireIdentifier() {
  if (!this.email && !this.mobile) this.invalidate('email', 'An email or mobile number is required')
  if (this.platformRole === 'ADMIN' && !this.email) this.invalidate('email', 'Admin accounts need an email address')
})

export const User = mongoose.models.User ?? mongoose.model('User', schema)
