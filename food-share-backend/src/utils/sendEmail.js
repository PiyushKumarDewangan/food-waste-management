import nodemailer from 'nodemailer'
import { env } from '../config/env.js'
import { logger } from './logger.js'

/**
 * Reusable SMTP transporter (when SMTP_* variables are configured).
 * HTTP API providers (Resend / Brevo) are preferred in cloud environments
 * like Render where outbound SMTP ports (25/465/587) may be restricted.
 */
let transporter = null

/**
 * Returns true if at least one real email delivery provider is configured.
 */
export function hasEmailProviderConfigured() {
  if (env.RESEND_API_KEY || env.BREVO_API_KEY) {
    return true
  }
  return Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS)
}

function getTransporter() {
  if (transporter) return transporter

  if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS) {
    return null
  }

  transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465, // true for port 465, false for 587/25 (STARTTLS)
    auth: {
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  })

  return transporter
}

function parseSender(rawFrom) {
  const match = /^"?([^"<]+?)"?\s*<([^>]+)>$/.exec((rawFrom || '').trim())
  if (match) {
    return { name: match[1].trim(), email: match[2].trim() }
  }
  return { name: 'FoodShare', email: (rawFrom || 'no-reply@foodshare.org').trim() }
}

function getFallbackCapableSender() {
  const parsed = parseSender(env.SMTP_FROM)
  const lower = parsed.email.toLowerCase()
  const isResendOrPlaceholder = lower.endsWith('@resend.dev') || lower.endsWith('@foodshare.org')
  if (isResendOrPlaceholder && env.SMTP_USER && env.SMTP_USER.includes('@')) {
    return { name: parsed.name || 'FoodShare', email: env.SMTP_USER.trim() }
  }
  return parsed
}

async function sendViaResend({ to, subject, html, text }) {
  const recipients = Array.isArray(to) ? to : [to]
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: env.SMTP_FROM,
      to: recipients,
      subject,
      html,
      text,
    }),
    signal: AbortSignal.timeout(15000),
  })

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const detail = data?.message || response.statusText || 'Request failed'
    const label = data?.name ? ` (${response.status} ${data.name})` : ` (${response.status})`
    const err = new Error(`Resend API error${label}: ${detail}`)
    err.statusCode = response.status
    const lowerDetail = String(detail).toLowerCase()
    if (
      response.status === 403 &&
      (lowerDetail.includes('only send testing emails') ||
        lowerDetail.includes('verify a domain') ||
        lowerDetail.includes('domain is not verified'))
    ) {
      err.isSandboxRestriction = true
    }
    throw err
  }
  logger.info(`Email sent via Resend to ${recipients.join(', ')} — id: ${data.id || 'n/a'}`)
  return data
}

async function sendViaBrevo({ to, subject, html, text }) {
  const sender = getFallbackCapableSender()
  const recipients = (Array.isArray(to) ? to : [to]).map((email) => ({ email }))
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': env.BREVO_API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sender,
      to: recipients,
      subject,
      htmlContent: html,
      textContent: text,
    }),
    signal: AbortSignal.timeout(15000),
  })

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const err = new Error(data?.message || `Brevo API failed (${response.status})`)
    err.statusCode = response.status
    throw err
  }
  logger.info(`Email sent via Brevo to ${recipients.map((r) => r.email).join(', ')} — messageId: ${data.messageId || 'n/a'}`)
  return data
}

async function sendViaSmtp({ to, subject, html, text }) {
  const transport = getTransporter()
  if (!transport) return null
  const sender = getFallbackCapableSender()
  const from = `"${sender.name}" <${sender.email}>`
  const info = await transport.sendMail({
    from,
    to,
    subject,
    html,
    text,
  })
  logger.info(`Email sent via SMTP to ${to} — messageId: ${info.messageId}`)
  return info
}

/**
 * Send an email via configured HTTP email API (Resend or Brevo) or SMTP,
 * automatically falling back across configured providers if one fails.
 * In development without credentials, logs the email instead of blocking.
 *
 * @param {Object} options
 * @param {string} options.to
 * @param {string} options.subject
 * @param {string} options.html
 * @param {string} [options.text]
 * @param {boolean} [options.suppressBodyLog]
 */
export async function sendEmail({ to, subject, html, text, suppressBodyLog = false }) {
  const attempts = []
  if (env.RESEND_API_KEY) attempts.push({ name: 'Resend', fn: () => sendViaResend({ to, subject, html, text }) })
  if (env.BREVO_API_KEY) attempts.push({ name: 'Brevo', fn: () => sendViaBrevo({ to, subject, html, text }) })
  if (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS) {
    attempts.push({ name: 'SMTP', fn: () => sendViaSmtp({ to, subject, html, text }) })
  }

  if (attempts.length === 0) {
    if (env.NODE_ENV === 'production') {
      const err = new Error('No email delivery provider (RESEND_API_KEY, BREVO_API_KEY, or SMTP_*) is configured.')
      err.code = 'NO_EMAIL_PROVIDER'
      throw err
    }
    // No SMTP/API configured in dev — redact sensitive OTP contents from logs.
    logger.warn('Email provider not configured — skipping real SMTP/API send in development.')
    if (suppressBodyLog) {
      logger.info(`[DEV EMAIL] To: ${to} | Subject: ${subject} | [Sensitive OTP content redacted]`)
    } else {
      logger.info(`[DEV EMAIL] To: ${to} | Subject: ${subject}\n${text || html}`)
    }
    return { simulated: true }
  }

  let lastError = null
  const failureSummaries = []
  for (const provider of attempts) {
    try {
      return await provider.fn()
    } catch (err) {
      lastError = err
      const codeOrStatus = err?.statusCode || err?.code || 'ERR'
      failureSummaries.push(`${provider.name} (${codeOrStatus})`)
      logger.warn(`${provider.name} delivery attempt failed: ${err.message}`)
    }
  }

  if (lastError && failureSummaries.length > 0) {
    lastError.providerSummary = failureSummaries.join(', ')
  }
  throw lastError
}
