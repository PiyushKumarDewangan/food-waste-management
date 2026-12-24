import rateLimit from 'express-rate-limit'

/**
 * Throttles brute-force attempts against auth endpoints. Keyed by IP.
 * Applied to /login and /register/* routes only — not the whole API.
 */
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 requests per window per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    statusCode: 429,
    message: 'Too many attempts. Please try again in a few minutes.',
  },
})

// Slightly stricter limiter specifically for login, since it's the highest-value target.
export const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20, // max 20 failed/login attempts per 15 min per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    statusCode: 429,
    message: 'Too many login attempts. Please try again in a few minutes.',
  },
})

export const otpVerifyRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    statusCode: 429,
    message: 'Too many verification attempts. Please wait a few minutes before retrying.',
  },
})

export const emailOtpSendRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    statusCode: 429,
    message: 'Too many verification code requests. Please wait a few minutes before retrying.',
  },
})

export default authRateLimiter
