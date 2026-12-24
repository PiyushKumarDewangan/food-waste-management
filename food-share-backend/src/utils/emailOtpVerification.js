import crypto from 'crypto'
import { env } from '../config/env.js'

const OTP_SECRET = env.JWT_ACCESS_SECRET

export const EMAIL_OTP_EXPIRY_MS = 5 * 60 * 1000 // 5 minutes
export const EMAIL_OTP_RESEND_COOLDOWN_MS = 60 * 1000 // 60 seconds cooldown
export const EMAIL_OTP_MAX_ATTEMPTS = 5
export const EMAIL_OTP_LOCKOUT_MS = 10 * 60 * 1000 // 10 minutes after max failed attempts
export const EMAIL_VERIFICATION_SESSION_TTL_MS = 30 * 60 * 1000 // 30 minutes to complete registration

/**
 * Normalizes email for consistent OTP hashing & verification lookup.
 */
export function normalizeEmailKey(email) {
  return String(email || '').trim().toLowerCase()
}

/**
 * Generates deduplicated email lookup candidates (exact lowercase plus
 * Gmail/Googlemail canonical form) so login & duplicate checks match whether an
 * email was saved before or after express-validator normalizeEmail().
 */
export function buildEmailLookupCandidates(email) {
  const exact = normalizeEmailKey(email)
  if (!exact || !exact.includes('@')) return exact ? [exact] : []

  const candidates = new Set([exact])
  const atIdx = exact.lastIndexOf('@')
  const local = exact.slice(0, atIdx)
  const domain = exact.slice(atIdx + 1)

  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    const plusIdx = local.indexOf('+')
    const baseLocal = (plusIdx >= 0 ? local.slice(0, plusIdx) : local).replace(/\./g, '')
    candidates.add(`${baseLocal}@gmail.com`)
    candidates.add(`${local}@gmail.com`)
  }

  return Array.from(candidates)
}

/**
 * Strips whitespace/prefixes from user-entered OTP strings.
 */
export function normalizeEmailOtpInput(otp) {
  return String(otp ?? '')
    .trim()
    .replace(/^#/, '')
    .replace(/\s+/g, '')
}

/**
 * Generates a cryptographically secure 6-digit numeric OTP.
 */
export function generateEmailOtp() {
  return crypto.randomInt(100000, 1000000).toString()
}

/**
 * Computes an HMAC-SHA256 hash binding an OTP to its recipient email.
 */
export function hashEmailOtp(email, otp) {
  const cleanEmail = normalizeEmailKey(email)
  const cleanOtp = normalizeEmailOtpInput(otp)
  return crypto
    .createHmac('sha256', OTP_SECRET)
    .update(`email-otp:${cleanEmail}:${cleanOtp}`)
    .digest('hex')
}

/**
 * Constant-time HMAC comparison for email OTP verification.
 */
export function compareEmailOtp(email, submittedOtp, expectedHash) {
  if (!expectedHash) return false
  const cleanOtp = normalizeEmailOtpInput(submittedOtp)
  if (!/^\d{6}$/.test(cleanOtp)) return false
  const candidate = hashEmailOtp(email, cleanOtp)
  const a = Buffer.from(candidate, 'hex')
  const b = Buffer.from(String(expectedHash), 'hex')
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

/**
 * Generates a cryptographically random proof token issued once OTP succeeds.
 */
export function generateVerificationProofToken() {
  return crypto.randomBytes(32).toString('hex')
}

/**
 * Hashes the post-OTP verification proof token bound to the verified email.
 */
export function hashVerificationProofToken(email, token) {
  const cleanEmail = normalizeEmailKey(email)
  return crypto
    .createHmac('sha256', OTP_SECRET)
    .update(`email-proof:${cleanEmail}:${String(token || '').trim()}`)
    .digest('hex')
}

/**
 * Constant-time comparison for the post-OTP verification proof token.
 */
export function compareVerificationProofToken(email, submittedToken, expectedHash) {
  if (!expectedHash || !submittedToken) return false
  const candidate = hashVerificationProofToken(email, submittedToken)
  const a = Buffer.from(candidate, 'hex')
  const b = Buffer.from(String(expectedHash), 'hex')
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}
