import crypto from 'crypto'
import { env } from '../config/env.js'

const CODE_SECRET = env.JWT_ACCESS_SECRET
const AES_KEY = crypto.createHash('sha256').update(`foodshare-otp-aes:${CODE_SECRET}`).digest()

export const OTP_MAX_ATTEMPTS = 5
export const OTP_LOCKOUT_MS = 10 * 60 * 1000 // 10 minutes after hitting max failed attempts

/**
 * Normalizes a user-submitted verification code by stripping whitespace and '#' prefix.
 */
export function normalizeSubmittedCode(code) {
  return String(code ?? '')
    .trim()
    .replace(/^#/, '')
    .replace(/\s+/g, '')
}

/**
 * Generates a cryptographically secure 6-digit numeric OTP.
 */
export function generateSecureOtp(excludeCode = '') {
  const excluded = normalizeSubmittedCode(excludeCode)
  for (let i = 0; i < 20; i++) {
    const candidate = crypto.randomInt(100000, 1000000).toString()
    if (!excluded || candidate !== excluded) {
      return candidate
    }
  }
  return crypto.randomInt(100000, 1000000).toString()
}

/**
 * Binds an OTP to a specific exchangeId and handover stage ('pickup' | 'delivery') using HMAC-SHA256.
 */
export function hashHandoverCode(code, exchangeId, stage) {
  const clean = normalizeSubmittedCode(code)
  return crypto
    .createHmac('sha256', CODE_SECRET)
    .update(`${String(exchangeId)}:${String(stage)}:${clean}`)
    .digest('hex')
}

/**
 * Constant-time hash comparison to prevent timing side-channels.
 */
export function compareHandoverCode(submittedCode, expectedHash, exchangeId, stage) {
  if (!expectedHash) return false
  const candidateHash = hashHandoverCode(submittedCode, exchangeId, stage)
  const a = Buffer.from(candidateHash, 'hex')
  const b = Buffer.from(String(expectedHash), 'hex')
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

/**
 * Encrypts the OTP at rest with AES-256-GCM so only authorized backend code-retrieval
 * paths can decrypt it for the legitimate code holder (Receiver or assigned Volunteer).
 */
export function encryptHandoverCode(code) {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', AES_KEY, iv)
  const encrypted = Buffer.concat([cipher.update(String(code), 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${iv.toString('hex')}.${tag.toString('hex')}.${encrypted.toString('hex')}`
}

/**
 * Decrypts a stored AES-256-GCM encrypted handover code. Returns null if malformed/empty.
 */
export function decryptHandoverCode(payload) {
  if (!payload || typeof payload !== 'string') return null
  const parts = payload.split('.')
  if (parts.length !== 3) return null
  try {
    const [ivHex, tagHex, dataHex] = parts
    const decipher = crypto.createDecipheriv('aes-256-gcm', AES_KEY, Buffer.from(ivHex, 'hex'))
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'))
    const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()])
    return decrypted.toString('utf8')
  } catch {
    return null
  }
}

/**
 * Builds the verification subdocument payload for a given exchange and stage.
 */
export function createStageVerificationPayload({ exchangeId, stage, excludeCode = '', expiresAt = null }) {
  const plainCode = generateSecureOtp(excludeCode)
  const codeHash = hashHandoverCode(plainCode, exchangeId, stage)
  const codeEncrypted = encryptHandoverCode(plainCode)
  return {
    plainCode,
    subdoc: {
      codeHash,
      codeEncrypted,
      generatedAt: new Date(),
      expiresAt: expiresAt || new Date(Date.now() + 48 * 60 * 60 * 1000),
      attempts: 0,
      maxAttempts: OTP_MAX_ATTEMPTS,
      lockedUntil: null,
      verified: false,
      verifiedAt: null,
      verifiedBy: null,
    },
  }
}

/**
 * Resolves the plaintext code for an authorized participant only (never for wrong role or verified stages).
 */
export function extractAuthorizedStageCode(exchange, stage) {
  if (!exchange) return null
  const stageData = exchange.verification?.[stage]
  if (stageData?.verified) return null
  if (stageData?.codeEncrypted) {
    return decryptHandoverCode(stageData.codeEncrypted)
  }
  // Safe backward compatibility for pre-upgrade records only
  if (stage === 'pickup' && exchange.pickupCode) return String(exchange.pickupCode)
  if (stage === 'delivery' && (exchange.deliveryCode || exchange.pickupCode)) {
    return exchange.deliveryType === 'direct_pickup'
      ? String(exchange.pickupCode || exchange.deliveryCode)
      : String(exchange.deliveryCode)
  }
  return null
}

/**
 * Removes all sensitive verification code fields from serialized exchange objects.
 */
export function sanitizeExchangeCodes(doc) {
  if (!doc) return doc
  delete doc.pickupCode
  delete doc.deliveryCode
  delete doc.handoverCodeEntered
  if (doc.verification) {
    doc.verification = {
      pickup: {
        generatedAt: doc.verification.pickup?.generatedAt || null,
        verified: Boolean(doc.verification.pickup?.verified),
        verifiedAt: doc.verification.pickup?.verifiedAt || null,
      },
      delivery: {
        generatedAt: doc.verification.delivery?.generatedAt || null,
        expiresAt: doc.verification.delivery?.expiresAt || null,
        verified: Boolean(doc.verification.delivery?.verified),
        verifiedAt: doc.verification.delivery?.verifiedAt || null,
      },
    }
  }
  return doc
}

/**
 * Atomic, race-safe verification helper bound to a specific exchange + stage.
 * Enforces ownership, expiry/cancellation, attempt limits, prior stage ordering,
 * constant-time hash verification, and single-use invalidation.
 */
export async function verifyExchangeHandoverStage({
  exchangeId,
  stage, // 'pickup' | 'delivery'
  submittedCode,
  actorUserId,
  expectedRoleOwnerField, // 'donor' | 'volunteer'
  requiredDeliveryType = null, // 'direct_pickup' | 'volunteer_delivery' | null
  allowedStatuses = [],
  requirePickupStageFirst = false,
  buildSuccessSet = () => ({}),
  timelineEntry,
  ExchangeModel,
  FoodDonationModel,
  ApiErrorClass,
}) {
  const cleanEntered = normalizeSubmittedCode(submittedCode)
  if (!cleanEntered || !/^\d{4,8}$/.test(cleanEntered)) {
    throw new ApiErrorClass(400, 'Please enter a valid numeric verification code.')
  }

  const exchange = await ExchangeModel.findById(exchangeId)
    .select('+verification.pickup.codeHash +verification.pickup.codeEncrypted +verification.delivery.codeHash +verification.delivery.codeEncrypted +pickupCode +deliveryCode')
    .populate('donation', 'title bestBefore expiresAt status quantity servings unit')

  if (!exchange) {
    throw new ApiErrorClass(404, 'Exchange not found.')
  }

  const ownerValue = exchange[expectedRoleOwnerField]?._id || exchange[expectedRoleOwnerField]
  if (!ownerValue || !ownerValue.equals(actorUserId)) {
    throw new ApiErrorClass(403, 'You are not authorized to verify this exchange handover.')
  }

  if (requiredDeliveryType && exchange.deliveryType !== requiredDeliveryType) {
    throw new ApiErrorClass(400, 'This verification action is not valid for this exchange type.')
  }

  if (exchange.status === 'cancelled') {
    throw new ApiErrorClass(400, 'This exchange has been cancelled. Verification codes are invalid.')
  }

  const stageData = exchange.verification?.[stage]
  const alreadyCompletedOrVerified =
    Boolean(stageData?.verified) ||
    exchange.status === 'completed' ||
    (stage === 'pickup' &&
      ['picked_up_by_volunteer', 'picked_up', 'out_for_delivery', 'awaiting_receiver_delivery', 'in_transit'].includes(
        exchange.status
      ))

  if (alreadyCompletedOrVerified) {
    throw new ApiErrorClass(409, 'This handover code has already been verified and cannot be reused.')
  }

  // Check expiry of exchange food / code
  const now = new Date()
  const donation = exchange.donation
  const isFoodExpired =
    donation &&
    (donation.status === 'expired' ||
      (donation.expiresAt && new Date(donation.expiresAt) <= now) ||
      (donation.bestBefore && new Date(donation.bestBefore) <= now))
  const isCodeExpired = stageData?.expiresAt && new Date(stageData.expiresAt) <= now
  if (isFoodExpired || isCodeExpired) {
    throw new ApiErrorClass(400, 'This exchange or verification code has expired.')
  }

  if (requirePickupStageFirst && exchange.deliveryType === 'volunteer_delivery') {
    const pickupDone = Boolean(exchange.verification?.pickup?.verified) || Boolean(exchange.pickedUpAt)
    if (!pickupDone) {
      throw new ApiErrorClass(400, 'Donor pickup handover must be verified before confirming delivery to the receiver.')
    }
  }

  if (allowedStatuses.length > 0 && !allowedStatuses.includes(exchange.status)) {
    throw new ApiErrorClass(400, `Cannot verify ${stage} handover while exchange is in status "${exchange.status}".`)
  }

  // Attempt / lockout enforcement
  const maxAttempts = stageData?.maxAttempts || OTP_MAX_ATTEMPTS
  if (stageData?.lockedUntil && new Date(stageData.lockedUntil) > now) {
    const waitMins = Math.max(1, Math.ceil((new Date(stageData.lockedUntil).getTime() - now.getTime()) / 60000))
    throw new ApiErrorClass(429, `Too many incorrect attempts. Please try again in ${waitMins} minute(s).`)
  }

  let isMatch = false
  if (stageData?.codeHash) {
    isMatch = compareHandoverCode(cleanEntered, stageData.codeHash, exchange._id, stage)
  } else {
    // Legacy record fallback when pre-upgrade Exchange has plaintext pickupCode/deliveryCode only
    const legacyExpected =
      stage === 'pickup'
        ? normalizeSubmittedCode(exchange.pickupCode)
        : exchange.deliveryType === 'direct_pickup'
        ? normalizeSubmittedCode(exchange.pickupCode || exchange.deliveryCode)
        : normalizeSubmittedCode(exchange.deliveryCode)
    if (legacyExpected && legacyExpected.length === cleanEntered.length) {
      isMatch = crypto.timingSafeEqual(Buffer.from(cleanEntered), Buffer.from(legacyExpected))
    }
  }

  if (!isMatch) {
    const nextAttempts = (stageData?.attempts || 0) + 1
    const reachedLimit = nextAttempts >= maxAttempts
    const failSet = reachedLimit
      ? {
          [`verification.${stage}.attempts`]: 0,
          [`verification.${stage}.lockedUntil`]: new Date(Date.now() + OTP_LOCKOUT_MS),
        }
      : {
          [`verification.${stage}.attempts`]: nextAttempts,
        }
    await ExchangeModel.updateOne({ _id: exchange._id }, { $set: failSet })

    if (reachedLimit) {
      throw new ApiErrorClass(429, 'Too many incorrect verification code attempts. Locked for 10 minutes.')
    }
    const remaining = maxAttempts - nextAttempts
    throw new ApiErrorClass(
      400,
      `Incorrect verification code. Please double-check and try again (${remaining} attempt${remaining === 1 ? '' : 's'} remaining).`
    )
  }

  const stageVerifiedPath = `verification.${stage}.verified`
  const extraSet = buildSuccessSet(exchange, now)
  const consumeSet = {
    [`verification.${stage}.verified`]: true,
    [`verification.${stage}.verifiedAt`]: now,
    [`verification.${stage}.verifiedBy`]: actorUserId,
    [`verification.${stage}.attempts`]: stageData?.attempts || 0,
    [`verification.${stage}.lockedUntil`]: null,
    [`verification.${stage}.codeHash`]: null,
    [`verification.${stage}.codeEncrypted`]: null,
    ...(stage === 'pickup' ? { pickupCode: null } : { deliveryCode: null }),
    ...(exchange.deliveryType === 'direct_pickup' ? { pickupCode: null, deliveryCode: null } : {}),
    ...extraSet,
  }

  const updated = await ExchangeModel.findOneAndUpdate(
    {
      _id: exchange._id,
      status: { $nin: ['cancelled', 'completed'] },
      [stageVerifiedPath]: { $ne: true },
    },
    {
      $set: consumeSet,
      ...(timelineEntry ? { $push: { timeline: timelineEntry } } : {}),
    },
    { new: true }
  )

  if (!updated) {
    throw new ApiErrorClass(409, 'Exchange handover was already completed or cancelled.')
  }

  if (updated.status === 'completed' && FoodDonationModel && updated.donation) {
    const don = await FoodDonationModel.findById(updated.donation)
    if (don && ((don.quantity ?? 0) <= 0 || (don.servings ?? 0) <= 0)) {
      don.status = 'completed'
      await don.save().catch(() => {})
    }
  }

  return { exchange: updated, originalDonation: donation }
}
