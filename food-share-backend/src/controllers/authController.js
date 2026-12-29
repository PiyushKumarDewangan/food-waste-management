import { asyncHandler } from '../utils/asyncHandler.js'
import { ApiError } from '../utils/ApiError.js'
import { ApiResponse } from '../utils/ApiResponse.js'
import { User } from '../models/User.js'
import { EmailVerification } from '../models/EmailVerification.js'
import { DonorProfile } from '../models/DonorProfile.js'
import { ReceiverProfile } from '../models/ReceiverProfile.js'
import { VolunteerProfile } from '../models/VolunteerProfile.js'
import { RefreshToken } from '../models/RefreshToken.js'
import { hashPassword, comparePassword } from '../utils/hashPassword.js'
import { hashToken } from '../utils/hashToken.js'
import { generateAccessToken, generateRefreshToken, verifyRefreshToken } from '../utils/generateTokens.js'
import { sendEmail, hasEmailProviderConfigured } from '../utils/sendEmail.js'
import { passwordResetEmail, passwordChangedEmail } from '../emails/passwordResetEmail.js'
import { emailVerificationOtpEmail } from '../emails/emailVerificationEmail.js'
import {
  EMAIL_OTP_EXPIRY_MS,
  EMAIL_OTP_RESEND_COOLDOWN_MS,
  EMAIL_OTP_MAX_ATTEMPTS,
  EMAIL_OTP_LOCKOUT_MS,
  EMAIL_VERIFICATION_SESSION_TTL_MS,
  normalizeEmailKey,
  buildEmailLookupCandidates,
  normalizeEmailOtpInput,
  generateEmailOtp,
  hashEmailOtp,
  compareEmailOtp,
  generateVerificationProofToken,
  hashVerificationProofToken,
  compareVerificationProofToken,
} from '../utils/emailOtpVerification.js'
import { env } from '../config/env.js'
import { logger } from '../utils/logger.js'
import crypto from 'crypto' // generate secure random reset tokens for password reset links

const REFRESH_COOKIE_MAX_AGE = 7 * 24 * 60 * 60 * 1000 // 7 days — keep in sync with JWT_REFRESH_EXPIRY

function isSecureCrossSiteRequest(req) {
  const forwardedProto = (req?.headers?.['x-forwarded-proto'] || '').toString().split(',')[0].trim().toLowerCase()
  return env.NODE_ENV === 'production' || Boolean(req?.secure) || forwardedProto === 'https'
}

function getRefreshCookieOptions(req) {
  const useSecureCrossSite = isSecureCrossSiteRequest(req)
  return {
    httpOnly: true, // Means: JavaScript in browser CANNOT read this cookie
    secure: useSecureCrossSite, // When secure:true Cookie only travels through HTTPS Never through normal HTTP.
    sameSite: useSecureCrossSite ? 'none' : 'lax', // Allow cross-site Vercel -> Render cookie transmission over HTTPS
    path: '/api/auth', // Cookie only works for routes inside: /api/auth/*
    maxAge: REFRESH_COOKIE_MAX_AGE,
  }
}

function getClearCookieOptions(req) {
  const useSecureCrossSite = isSecureCrossSiteRequest(req)
  return {
    httpOnly: true,
    secure: useSecureCrossSite,
    sameSite: useSecureCrossSite ? 'none' : 'lax',
    path: '/api/auth',
  }
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

async function issueTokens(res, user, req) {
  const accessToken = generateAccessToken(user)
  const rawRefreshToken = generateRefreshToken(user)

  const decoded = verifyRefreshToken(rawRefreshToken)
  await RefreshToken.create({
    user: user._id,
    tokenHash: hashToken(rawRefreshToken),
    expiresAt: new Date(decoded.exp * 1000),
    createdByIp: req.ip,
  })

  res.cookie(env.REFRESH_COOKIE_NAME, rawRefreshToken, getRefreshCookieOptions(req))
  return accessToken
}

function checkDuplicateEmailOrPhone(email, phone) {
  const emailCandidates = buildEmailLookupCandidates(email)
  if (phone) {
    return User.findOne({ $or: [{ email: { $in: emailCandidates } }, { phone: String(phone).trim() }] })
  }
  return User.findOne({ email: { $in: emailCandidates } })
}

async function issueRegistrationEmailOtp(req, res, { isResend = false } = {}) {
  const cleanEmail = normalizeEmailKey(req.body.email)
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new ApiError(400, 'Please provide a valid email address.')
  }
  const fullName = String(req.body.fullName || '').trim()
  const cleanPhone = req.body.phone ? String(req.body.phone).trim() : ''

  // Check duplicate email (and phone if supplied) before sending any OTP
  const existingEmailUser = await User.findOne({ email: { $in: buildEmailLookupCandidates(cleanEmail) } })
  if (existingEmailUser) {
    throw new ApiError(409, 'An account with this email already exists. Please log in instead.')
  }
  if (cleanPhone) {
    const existingPhoneUser = await User.findOne({ phone: cleanPhone })
    if (existingPhoneUser) {
      throw new ApiError(409, 'An account with this phone number already exists.')
    }
  }

  const now = new Date()
  let record = await EmailVerification.findOne({ email: cleanEmail }).select('+otpHash')

  if (record?.lockedUntil && new Date(record.lockedUntil) > now) {
    const waitMins = Math.max(1, Math.ceil((new Date(record.lockedUntil).getTime() - now.getTime()) / 60000))
    throw new ApiError(429, `Too many failed verification attempts. Please wait ${waitMins} minute(s) before requesting a new code.`)
  }

  if (record?.lastSentAt) {
    const elapsedMs = now.getTime() - new Date(record.lastSentAt).getTime()
    if (elapsedMs < EMAIL_OTP_RESEND_COOLDOWN_MS) {
      const waitSec = Math.max(1, Math.ceil((EMAIL_OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000))
      res.set('Retry-After', String(waitSec))
      throw new ApiError(429, `Please wait ${waitSec}s before requesting another verification code.`, [
        { retryAfterSeconds: waitSec },
      ])
    }
  }

  const otp = generateEmailOtp()
  const otpHash = hashEmailOtp(cleanEmail, otp)
  const expiresAt = new Date(now.getTime() + EMAIL_OTP_EXPIRY_MS)
  const prevLastSentAt = record?.lastSentAt || null
  const prevResendCount = record?.resendCount || 0

  if (!record) {
    record = new EmailVerification({
      email: cleanEmail,
      fullName,
      otpHash,
      verifiedTokenHash: null,
      isVerified: false,
      attempts: 0,
      maxAttempts: EMAIL_OTP_MAX_ATTEMPTS,
      lockedUntil: null,
      expiresAt,
      verificationExpiresAt: null,
      verifiedAt: null,
      lastSentAt: now,
      resendCount: 0,
      consumedAt: null,
    })
  } else {
    if (fullName) record.fullName = fullName
    record.otpHash = otpHash
    record.verifiedTokenHash = null
    record.isVerified = false
    record.attempts = 0
    record.maxAttempts = EMAIL_OTP_MAX_ATTEMPTS
    record.lockedUntil = null
    record.expiresAt = expiresAt
    record.verificationExpiresAt = null
    record.verifiedAt = null
    record.lastSentAt = now
    record.resendCount = isResend ? prevResendCount + 1 : prevResendCount
    record.consumedAt = null
  }

  await record.save()

  const emailContent = emailVerificationOtpEmail({
    fullName: record.fullName || fullName,
    otp,
    expiryMinutes: 5,
  })

  let deliveryResult
  try {
    deliveryResult = await sendEmail({
      to: cleanEmail,
      ...emailContent,
      suppressBodyLog: true,
    })
  } catch (err) {
    // Roll back cooldown/OTP if email dispatch failed so the user can retry immediately
    record.lastSentAt = prevLastSentAt
    record.otpHash = null
    await record.save().catch(() => {})
    logger.error(`Failed to send registration email OTP to ${cleanEmail}:`, err.message)
    if (err?.code === 'NO_EMAIL_PROVIDER' || !hasEmailProviderConfigured()) {
      throw new ApiError(503, 'Verification email service is not configured on the server yet. Please contact the administrator.')
    }
    if (err?.isSandboxRestriction) {
      throw new ApiError(
        502,
        'Verification email could not be sent because the server email sender is restricted to test recipients. Please configure a verified sending domain, Brevo API key, or SMTP on the server.'
      )
    }
    const detailSuffix = err?.providerSummary ? ` [${err.providerSummary}]` : ''
    throw new ApiError(502, `Unable to send verification email right now${detailSuffix}. Please try again in a moment.`)
  }

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        email: cleanEmail,
        deliveryProvider: deliveryResult?.provider || 'unknown',
        expiresInSeconds: Math.round(EMAIL_OTP_EXPIRY_MS / 1000),
        cooldownSeconds: Math.round(EMAIL_OTP_RESEND_COOLDOWN_MS / 1000),
      },
      isResend
        ? 'A new 6-digit verification code has been sent to your email.'
        : 'A 6-digit verification code has been sent to your email.'
    )
  )
}

async function requireVerifiedRegistrationEmail(email, emailVerificationToken) {
  const cleanEmail = normalizeEmailKey(email)
  const record = await EmailVerification.findOne({ email: cleanEmail }).select('+verifiedTokenHash')

  if (!record || !record.isVerified || record.consumedAt) {
    throw new ApiError(403, 'Email verification is required before completing registration.')
  }

  const now = new Date()
  if (!record.verificationExpiresAt || new Date(record.verificationExpiresAt) <= now) {
    throw new ApiError(403, 'Your email verification session expired. Please verify your email again.')
  }

  if (!compareVerificationProofToken(cleanEmail, emailVerificationToken, record.verifiedTokenHash)) {
    throw new ApiError(403, 'Invalid email verification token. Please verify your email again.')
  }

  return record
}

async function consumeVerifiedRegistrationEmail(verificationRecordId) {
  if (!verificationRecordId) return
  await EmailVerification.updateOne(
    { _id: verificationRecordId },
    {
      $set: {
        consumedAt: new Date(),
        verifiedTokenHash: null,
        otpHash: null,
      },
    }
  ).catch(() => {})
}

// ---------------------------------------------------------------------------
// POST /api/auth/email-otp/send
// ---------------------------------------------------------------------------
export const sendRegistrationEmailOtp = asyncHandler(async (req, res) => {
  return issueRegistrationEmailOtp(req, res, { isResend: false })
})

// ---------------------------------------------------------------------------
// POST /api/auth/email-otp/resend
// ---------------------------------------------------------------------------
export const resendRegistrationEmailOtp = asyncHandler(async (req, res) => {
  return issueRegistrationEmailOtp(req, res, { isResend: true })
})

// ---------------------------------------------------------------------------
// POST /api/auth/email-otp/verify
// ---------------------------------------------------------------------------
export const verifyRegistrationEmailOtp = asyncHandler(async (req, res) => {
  const cleanEmail = normalizeEmailKey(req.body.email)
  const cleanOtp = normalizeEmailOtpInput(req.body.otp)
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new ApiError(400, 'Please provide a valid email address.')
  }

  const existingUser = await User.findOne({ email: cleanEmail })
  if (existingUser) {
    throw new ApiError(409, 'An account with this email already exists. Please log in instead.')
  }

  const record = await EmailVerification.findOne({ email: cleanEmail }).select('+otpHash')
  if (!record) {
    throw new ApiError(400, 'No verification code found for this email. Please request a verification code first.')
  }

  const now = new Date()
  if (record.lockedUntil && new Date(record.lockedUntil) > now) {
    const waitMins = Math.max(1, Math.ceil((new Date(record.lockedUntil).getTime() - now.getTime()) / 60000))
    throw new ApiError(429, `Too many incorrect attempts. Please try again in ${waitMins} minute(s).`)
  }

  if (!record.otpHash || !record.expiresAt || new Date(record.expiresAt) <= now) {
    throw new ApiError(400, 'Verification code has expired. Please click Resend OTP to receive a new code.')
  }

  const isMatch = compareEmailOtp(cleanEmail, cleanOtp, record.otpHash)
  if (!isMatch) {
    const nextAttempts = (record.attempts || 0) + 1
    const maxAttempts = record.maxAttempts || EMAIL_OTP_MAX_ATTEMPTS
    if (nextAttempts >= maxAttempts) {
      record.attempts = 0
      record.otpHash = null
      record.isVerified = false
      record.lockedUntil = new Date(now.getTime() + EMAIL_OTP_LOCKOUT_MS)
      await record.save()
      throw new ApiError(429, 'Too many incorrect verification code attempts. Locked for 10 minutes.')
    }

    record.attempts = nextAttempts
    record.isVerified = false
    await record.save()
    const remaining = maxAttempts - nextAttempts
    throw new ApiError(
      400,
      `Incorrect verification code. Please check your email and try again (${remaining} attempt${remaining === 1 ? '' : 's'} remaining).`
    )
  }

  const proofToken = generateVerificationProofToken()
  record.isVerified = true
  record.verifiedAt = now
  record.verificationExpiresAt = new Date(now.getTime() + EMAIL_VERIFICATION_SESSION_TTL_MS)
  record.verifiedTokenHash = hashVerificationProofToken(cleanEmail, proofToken)
  record.otpHash = null
  record.attempts = 0
  record.lockedUntil = null
  record.consumedAt = null
  await record.save()

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        email: cleanEmail,
        emailVerified: true,
        emailVerificationToken: proofToken,
      },
      'Email verified successfully! Continue to complete your registration.'
    )
  )
})

// ---------------------------------------------------------------------------
// POST /api/auth/register/donor
// ---------------------------------------------------------------------------
export const registerDonor = asyncHandler(async (req, res) => {
  const {
    fullName, email, phone, password, city,
    emailVerificationToken,
    donorType, organizationName, pickupAddress, pickupAvailability, foodSafetyAccepted,
  } = req.body

  const existing = await checkDuplicateEmailOrPhone(email, phone)
  if (existing) throw new ApiError(409, 'An account with this email or phone already exists.')

  const verificationRecord = await requireVerifiedRegistrationEmail(email, emailVerificationToken)

  const passwordHash = await hashPassword(password)

  let user
  try {
    user = await User.create({
      fullName,
      email: normalizeEmailKey(email),
      phone: String(phone).trim(),
      city,
      passwordHash,
      role: 'donor',
      status: 'active', // Donors are auto-verified per product spec
      isEmailVerified: true,
      emailVerificationRequired: true,
    })
  } catch (err) {
    if (err?.code === 11000) {
      throw new ApiError(409, 'An account with this email or phone already exists.')
    }
    throw err
  }

  await DonorProfile.create({
    user: user._id,
    donorType,
    organizationName: organizationName || '',
    pickupAddress,
    pickupAvailability,
    foodSafetyAccepted: foodSafetyAccepted === true || foodSafetyAccepted === 'true',
  })

  await consumeVerifiedRegistrationEmail(verificationRecord._id)

  const accessToken = await issueTokens(res, user, req)

  return res
    .status(201)
    .json(new ApiResponse(201, { accessToken, user: user.toSafeObject(), status: 'active' }, 'Donor account created successfully.'))
})

// ---------------------------------------------------------------------------
// POST /api/auth/register/receiver
// ---------------------------------------------------------------------------
export const registerReceiver = asyncHandler(async (req, res) => {
  const {
    fullName, email, phone, password, city,
    emailVerificationToken,
    organizationName, contactPerson, organizationAddress, storageCapacity, operatingHours,
  } = req.body

  const existing = await checkDuplicateEmailOrPhone(email, phone)
  if (existing) throw new ApiError(409, 'An account with this email or phone already exists.')

  const verificationRecord = await requireVerifiedRegistrationEmail(email, emailVerificationToken)

  const passwordHash = await hashPassword(password)

  let user
  try {
    user = await User.create({
      fullName,
      email: normalizeEmailKey(email),
      phone: String(phone).trim(),
      city,
      passwordHash,
      role: 'receiver',
      status: 'pending_review', // Requires admin approval before login is allowed
      isEmailVerified: true,
      emailVerificationRequired: true,
    })
  } catch (err) {
    if (err?.code === 11000) {
      throw new ApiError(409, 'An account with this email or phone already exists.')
    }
    throw err
  }

  await ReceiverProfile.create({
    user: user._id,
    organizationName,
    contactPerson,
    organizationAddress,
    dropoffAddress: organizationAddress,
    storageCapacity,
    operatingHours,
    verificationDocumentUrl: req.file ? `/uploads/verification-docs/${req.file.filename}` : null,
    verificationDocumentOriginalName: req.file ? req.file.originalname : null,
  })

  await consumeVerifiedRegistrationEmail(verificationRecord._id)

  // No tokens issued yet — the account must be approved before the user can log in.
  return res
    .status(201)
    .json(new ApiResponse(201, { user: user.toSafeObject(), status: 'pending_review' }, 'Registration submitted for review.'))
})

// ---------------------------------------------------------------------------
// POST /api/auth/register/volunteer
// ---------------------------------------------------------------------------
export const registerVolunteer = asyncHandler(async (req, res) => {
  const {
    fullName, email, phone, password, city,
    emailVerificationToken,
    availableDays, preferredTime, serviceRadius, transportType, vehicleNumber, guidelinesAccepted,
  } = req.body

  const existing = await checkDuplicateEmailOrPhone(email, phone)
  if (existing) throw new ApiError(409, 'An account with this email or phone already exists.')

  const verificationRecord = await requireVerifiedRegistrationEmail(email, emailVerificationToken)

  const passwordHash = await hashPassword(password)

  let user
  try {
    user = await User.create({
      fullName,
      email: normalizeEmailKey(email),
      phone: String(phone).trim(),
      city,
      passwordHash,
      role: 'volunteer',
      status: 'pending_review',
      isEmailVerified: true,
      emailVerificationRequired: true,
    })
  } catch (err) {
    if (err?.code === 11000) {
      throw new ApiError(409, 'An account with this email or phone already exists.')
    }
    throw err
  }

  const parsedDays = Array.isArray(availableDays) ? availableDays : JSON.parse(availableDays || '[]')

  await VolunteerProfile.create({
    user: user._id,
    availableDays: parsedDays,
    preferredTime,
    serviceRadius,
    operatingNeighborhood: (req.body.operatingNeighborhood || city || '').trim(),
    transportType,
    vehicleNumber: vehicleNumber || '',
    guidelinesAccepted: guidelinesAccepted === true || guidelinesAccepted === 'true',
  })

  await consumeVerifiedRegistrationEmail(verificationRecord._id)

  return res
    .status(201)
    .json(new ApiResponse(201, { user: user.toSafeObject(), status: 'pending_review' }, 'Registration submitted for review.'))
})

// ---------------------------------------------------------------------------
// POST /api/auth/login
// ---------------------------------------------------------------------------
export const login = asyncHandler(async (req, res) => {
  const { identifier, password } = req.body

  const cleanIdentifier = String(identifier || '').trim()
  const isEmail = cleanIdentifier.includes('@')
  const query = isEmail
    ? { email: { $in: buildEmailLookupCandidates(cleanIdentifier) } }
    : { phone: cleanIdentifier }

  const user = await User.findOne(query).select('+passwordHash')
  if (!user) throw new ApiError(401, 'Invalid email/phone or password.')

  if (user.authProvider === 'google' && !user.passwordHash) {
    throw new ApiError(400, 'This account uses Google sign-in. Please continue with Google.')
  }

  const isPasswordValid = await comparePassword(password, user.passwordHash)
  if (!isPasswordValid) throw new ApiError(401, 'Invalid email/phone or password.')

  if (user.emailVerificationRequired && !user.isEmailVerified) {
    throw new ApiError(403, 'Please verify your email address before logging in.')
  }

  if (user.status === 'pending_review') {
    throw new ApiError(403, 'Your account is still under review. We will notify you once approved.')
  }
  if (user.status === 'rejected') {
    throw new ApiError(403, 'Your registration was not approved. Please contact support.')
  }
  if (user.status === 'suspended') {
    throw new ApiError(403, 'Your account has been suspended. Please contact support.')
  }

  user.lastLoginAt = new Date()
  await user.save()

  const accessToken = await issueTokens(res, user, req)

  return res
    .status(200)
    .json(new ApiResponse(200, { accessToken, user: user.toSafeObject() }, 'Login successful.'))
})

// ---------------------------------------------------------------------------
// POST /api/auth/refresh
// ---------------------------------------------------------------------------
export const refresh = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[env.REFRESH_COOKIE_NAME]
  if (!rawToken) throw new ApiError(401, 'No refresh token provided. Please log in again.')
//401 Unauthorized You don't have valid authentication.

  let decoded
  try {
    decoded = verifyRefreshToken(rawToken)
  } catch (err) {
    throw new ApiError(401, 'Refresh token invalid or expired. Please log in again.')
  }

  const tokenHash = hashToken(rawToken)
  const storedToken = await RefreshToken.findOne({ tokenHash })

  if (!storedToken || storedToken.revoked) {
    // Reuse of a revoked/rotated token — possible token theft. Revoke everything for this user.
    if (storedToken) {
      await RefreshToken.updateMany({ user: storedToken.user, revoked: false }, { revoked: true, revokedAt: new Date() })
    }
    //This immediately logs out every device.
    
    res.clearCookie(env.REFRESH_COOKIE_NAME, getClearCookieOptions(req))
    throw new ApiError(401, 'Session invalid. Please log in again.')
  }

  const user = await User.findById(decoded.sub)
  if (!user) throw new ApiError(401, 'User account no longer exists.')
  if ((user.emailVerificationRequired && !user.isEmailVerified) || user.status !== 'active') {
    res.clearCookie(env.REFRESH_COOKIE_NAME, getClearCookieOptions(req))
    throw new ApiError(403, 'Account not verified or inactive. Please verify and log in again.')
  }

  // Rotate: revoke the old token, issue a brand new one.
  storedToken.revoked = true
  storedToken.revokedAt = new Date()

  const newAccessToken = generateAccessToken(user)
  const newRawRefreshToken = generateRefreshToken(user)
  const newDecoded = verifyRefreshToken(newRawRefreshToken)

  const newTokenDoc = await RefreshToken.create({
    user: user._id,
    tokenHash: hashToken(newRawRefreshToken),
    expiresAt: new Date(newDecoded.exp * 1000),
    createdByIp: req.ip,
  })

  storedToken.replacedByTokenHash = newTokenDoc.tokenHash
  await storedToken.save()

  res.cookie(env.REFRESH_COOKIE_NAME, newRawRefreshToken, getRefreshCookieOptions(req))

  return res
    .status(200)
    .json(new ApiResponse(200, { accessToken: newAccessToken, user: user.toSafeObject() }, 'Token refreshed.'))
})

// ---------------------------------------------------------------------------
// POST /api/auth/logout
// ---------------------------------------------------------------------------
export const logout = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[env.REFRESH_COOKIE_NAME]

  if (rawToken) {
    const tokenHash = hashToken(rawToken)
    await RefreshToken.updateOne({ tokenHash }, { revoked: true, revokedAt: new Date() })
  }

  res.clearCookie(env.REFRESH_COOKIE_NAME, getClearCookieOptions(req))
  return res.status(200).json(new ApiResponse(200, null, 'Logged out successfully.'))
})

// ---------------------------------------------------------------------------
// GET /api/auth/me  (protected — requires `authenticate` middleware)
// ---------------------------------------------------------------------------
export const getMe = asyncHandler(async (req, res) => {
  return res.status(200).json(new ApiResponse(200, { user: req.user.toSafeObject() }, 'Current user fetched.'))
})

// ---------------------------------------------------------------------------
// POST /api/auth/upload-avatar (protected — requires `authenticate` + `uploadAvatar`)
// ---------------------------------------------------------------------------
export const uploadUserAvatar = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new ApiError(400, 'Please select an image file (JPG, JPEG, PNG, or WebP) to upload.')
  }

  const avatarUrl = `/uploads/avatars/${req.file.filename}`

  const user = await User.findByIdAndUpdate(
    req.user._id,
    { avatar: avatarUrl },
    { new: true }
  )

  if (!user) {
    throw new ApiError(404, 'User not found.')
  }

  // Also sync avatar to role-specific profiles if applicable
  if (user.role === 'volunteer') {
    await VolunteerProfile.findOneAndUpdate(
      { user: user._id },
      { avatar: avatarUrl }
    ).catch(() => {})
  }

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        avatar: avatarUrl,
        user: user.toSafeObject(),
      },
      'Profile photo updated successfully.'
    )
  )
})

// ---------------------------------------------------------------------------
// PATCH /api/auth/change-password (protected — requires `authenticate`)
// ---------------------------------------------------------------------------
export const changePassword = asyncHandler(async (req, res) => {
  const { newPassword, confirmPassword } = req.body

  if (!newPassword) {
    throw new ApiError(400, 'New password is required.')
  }

  if (confirmPassword && newPassword !== confirmPassword) {
    throw new ApiError(400, 'New password and confirm password do not match.')
  }

  if (newPassword.length < 8) {
    throw new ApiError(400, 'New password must be at least 8 characters long.')
  }

  // Explicitly query authenticated user's passwordHash
  const user = await User.findById(req.user._id).select('+passwordHash')
  if (!user) {
    throw new ApiError(404, 'User account no longer exists.')
  }

  if (user.passwordHash) {
    const isSamePassword = await comparePassword(newPassword, user.passwordHash)
    if (isSamePassword) {
      throw new ApiError(400, 'New password cannot be the same as your current password.')
    }
  }

  user.passwordHash = await hashPassword(newPassword)
  await user.save()

  return res.status(200).json(
    new ApiResponse(200, null, 'Password updated successfully.')
  )
})



// ---------------------------------------------------------------------------
// POST /api/auth/forgot-password
// ---------------------------------------------------------------------------
export const forgotPassword = asyncHandler(async (req, res) => {
  if (env.NODE_ENV === 'production' && !hasEmailProviderConfigured()) {
    throw new ApiError(
      503,
      'Password reset email service is not configured on the server yet. Please contact the administrator.'
    )
  }

  const { email } = req.body
  const user = await User.findOne({ email: { $in: buildEmailLookupCandidates(email) } })

  // Always respond with the same message whether or not the account exists —
  // this prevents attackers from using this endpoint to enumerate valid emails.
  const genericMessage = 'If an account exists for this email, reset instructions have been sent.'

  if (!user) {
    return res.status(200).json(new ApiResponse(200, null, genericMessage))
  }

  const rawResetToken = crypto.randomBytes(32).toString('hex')
  user.passwordResetTokenHash = hashToken(rawResetToken)
  user.passwordResetExpires = new Date(Date.now() + 60 * 60 * 1000) // 1 hour
  await user.save()

  const frontendBase = env.FRONTEND_URL.replace(/\/+$/, '')
  const resetUrl = `${frontendBase}/reset-password?token=${rawResetToken}`
  const { subject, html, text } = passwordResetEmail({ fullName: user.fullName, resetUrl })

  try {
    await sendEmail({ to: user.email, subject, html, text })
  } catch (err) {
    // Don't leak email-provider failures to the client — the generic
    // message is returned either way. The real error is logged server-side
    // so it's debuggable without exposing anything to a potential attacker.
    logger.error('Failed to send password reset email:', err.message)
  }

  return res.status(200).json(new ApiResponse(200, null, genericMessage))
})

// ---------------------------------------------------------------------------
// POST /api/auth/reset-password
// ---------------------------------------------------------------------------
export const resetPassword = asyncHandler(async (req, res) => {
  const { token, newPassword } = req.body
  const tokenHash = hashToken(token)

  const user = await User.findOne({
    passwordResetTokenHash: tokenHash,
    passwordResetExpires: { $gt: new Date() },
  }).select('+passwordResetTokenHash +passwordResetExpires')

  if (!user) throw new ApiError(400, 'Reset link is invalid or has expired.')

  user.passwordHash = await hashPassword(newPassword)
  user.passwordResetTokenHash = null
  user.passwordResetExpires = null
  await user.save()

  // Invalidate all existing sessions for this user as a security measure.
  await RefreshToken.updateMany({ user: user._id, revoked: false }, { revoked: true, revokedAt: new Date() })

  try {
    const { subject, html, text } = passwordChangedEmail({ fullName: user.fullName })
    await sendEmail({ to: user.email, subject, html, text })
  } catch (err) {
    // A failed notification email should never block a successful password reset.
    logger.error('Failed to send password-changed confirmation email:', err.message)
  }

  return res.status(200).json(new ApiResponse(200, null, 'Password reset successful. Please log in.'))
})

// ---------------------------------------------------------------------------
// POST /api/auth/google  (placeholder — wire up google-auth-library later)
// ---------------------------------------------------------------------------
export const googleLogin = asyncHandler(async (req, res) => {
  // TODO: verify req.body.credential using google-auth-library's OAuth2Client,
  // extract { email, name, sub: googleId } from the verified payload, then
  // findOrCreate a User with authProvider: 'google', googleId, and issue tokens
  // via issueTokens(res, user, req) exactly like the other flows above.
  throw new ApiError(501, 'Google login is not yet implemented on the backend.')
})
