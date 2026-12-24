import mongoose from 'mongoose'

/**
 * Tracks pre-registration email OTP verification before creating a User account.
 * Plaintext OTPs and verification tokens are never persisted or exposed in logs.
 */
const emailVerificationSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    fullName: {
      type: String,
      trim: true,
      default: '',
    },
    otpHash: {
      type: String,
      default: null,
      select: false,
    },
    verifiedTokenHash: {
      type: String,
      default: null,
      select: false,
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    attempts: {
      type: Number,
      default: 0,
    },
    maxAttempts: {
      type: Number,
      default: 5,
    },
    lockedUntil: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
    verificationExpiresAt: {
      type: Date,
      default: null,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    lastSentAt: {
      type: Date,
      default: null,
    },
    resendCount: {
      type: Number,
      default: 0,
    },
    consumedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
)

// Auto-cleanup stale verification records after 24 hours
emailVerificationSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 86400 })

export const EmailVerification = mongoose.model('EmailVerification', emailVerificationSchema)
export default EmailVerification
