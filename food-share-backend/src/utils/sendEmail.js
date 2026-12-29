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
  let cleaned = String(rawFrom || '').trim()
  // Strip accidental enclosing quotes around the whole value (e.g. from pasting into Render UI)
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"') && !cleaned.slice(1, -1).includes('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'") && !cleaned.slice(1, -1).includes("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim()
  }

  const emailMatch = /<([^<>\s]+@[^<>\s]+)>/.exec(cleaned) || /([^\s<>"']+@[^\s<>"']+)/.exec(cleaned)
  const email = (emailMatch ? emailMatch[1] : 'no-reply@foodshare.org').replace(/^['"<]+|['">]+$/g, '').trim()

  const beforeAngle = cleaned.includes('<') ? cleaned.slice(0, cleaned.indexOf('<')).trim() : ''
  const name = beforeAngle.replace(/^["']+|["']+$/g, '').trim() || 'FoodShare'

  return { name, email }
}

function getFallbackCapableSender() {
  const parsed = parseSender(env.SMTP_FROM)
  if (env.BREVO_SENDER_EMAIL && env.BREVO_SENDER_EMAIL.includes('@')) {
    return { name: parsed.name || 'FoodShare', email: parseSender(env.BREVO_SENDER_EMAIL).email }
  }
  const lower = parsed.email.toLowerCase()
  const isResendOrPlaceholder = lower.endsWith('@resend.dev') || lower.endsWith('@foodshare.org')
  if (isResendOrPlaceholder && env.SMTP_USER && env.SMTP_USER.includes('@')) {
    return { name: parsed.name || 'FoodShare', email: parseSender(env.SMTP_USER).email }
  }
  return parsed
}

function sanitizeProviderDetail(rawMessage) {
  return String(rawMessage || '')
    .replace(/re_[A-Za-z0-9_]+|xkeysib-[A-Za-z0-9-]+/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140)
}

async function sendViaResend({ to, subject, html, text }) {
  const recipients = Array.isArray(to) ? to : [to]
  const parsed = parseSender(env.SMTP_FROM)
  const fromHeader = `${parsed.name} <${parsed.email}>`
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromHeader,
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
    err.providerDetail = sanitizeProviderDetail(detail)
    const lowerDetail = String(detail).toLowerCase()
    if (
      (response.status === 403 || response.status === 422) &&
      (lowerDetail.includes('only send testing emails') ||
        lowerDetail.includes('verify a domain') ||
        lowerDetail.includes('domain is not verified'))
    ) {
      err.isSandboxRestriction = true
    }
    throw err
  }
  logger.info(`Email sent via Resend to ${recipients.join(', ')} — id: ${data.id || 'n/a'}`)
  return { ...data, provider: 'resend' }
}

let cachedBrevoSender = null

function isPlaceholderSenderEmail(email) {
  const lower = String(email || '').trim().toLowerCase()
  return !lower || lower.endsWith('@resend.dev') || lower.endsWith('@foodshare.org')
}

async function resolveBrevoSender() {
  const candidate = getFallbackCapableSender()
  if (!isPlaceholderSenderEmail(candidate.email)) {
    return candidate
  }

  if (cachedBrevoSender) {
    return cachedBrevoSender
  }

  try {
    const res = await fetch('https://api.brevo.com/v3/senders', {
      method: 'GET',
      headers: { 'api-key': env.BREVO_API_KEY },
      signal: AbortSignal.timeout(10000),
    })
    if (res.ok) {
      const data = await res.json().catch(() => ({}))
      const senders = Array.isArray(data?.senders) ? data.senders : []
      const activeSender = senders.find((s) => s?.active && s?.email && !isPlaceholderSenderEmail(s.email))
      if (activeSender) {
        cachedBrevoSender = {
          name: activeSender.name || candidate.name || 'FoodShare',
          email: String(activeSender.email).trim(),
        }
        logger.info(`Auto-selected verified Brevo sender: ${cachedBrevoSender.email}`)
        return cachedBrevoSender
      }
    }
  } catch (lookupErr) {
    logger.warn(`Failed to auto-discover Brevo verified sender: ${lookupErr.message}`)
  }

  const err = new Error(
    `Brevo sender "${candidate.email}" is an unverified placeholder. Set BREVO_SENDER_EMAIL or SMTP_FROM on the server to your verified Brevo email.`
  )
  err.statusCode = 400
  err.providerDetail = 'Sender is still placeholder; set BREVO_SENDER_EMAIL to your verified Brevo sender'
  throw err
}

async function sendViaBrevo({ to, subject, html, text }) {
  const sender = await resolveBrevoSender()
  const recipients = (Array.isArray(to) ? to : [to]).map((email) => ({ email: String(email).trim() }))
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': env.BREVO_API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sender,
      replyTo: sender,
      to: recipients,
      subject,
      htmlContent: html,
      textContent: text,
    }),
    signal: AbortSignal.timeout(15000),
  })

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const detail = data?.message || data?.code || `Brevo API failed (${response.status})`
    const err = new Error(detail)
    err.statusCode = response.status
    err.providerDetail = sanitizeProviderDetail(detail)
    throw err
  }
  logger.info(`Email sent via Brevo to ${recipients.map((r) => r.email).join(', ')} — messageId: ${data.messageId || 'n/a'}`)
  return { ...data, provider: 'brevo' }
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
  return { ...info, provider: 'smtp' }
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
  const senderEmail = parseSender(env.SMTP_FROM).email.toLowerCase()
  const preferBrevoFirst =
    Boolean(env.BREVO_API_KEY) &&
    (Boolean(env.BREVO_SENDER_EMAIL) || senderEmail.endsWith('@resend.dev') === false)

  if (preferBrevoFirst) {
    attempts.push({ name: 'Brevo', fn: () => sendViaBrevo({ to, subject, html, text }) })
    if (env.RESEND_API_KEY) attempts.push({ name: 'Resend', fn: () => sendViaResend({ to, subject, html, text }) })
  } else {
    if (env.RESEND_API_KEY) attempts.push({ name: 'Resend', fn: () => sendViaResend({ to, subject, html, text }) })
    if (env.BREVO_API_KEY) attempts.push({ name: 'Brevo', fn: () => sendViaBrevo({ to, subject, html, text }) })
  }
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
    return { simulated: true, provider: 'simulated' }
  }

  let lastError = null
  const failureSummaries = []
  for (const provider of attempts) {
    try {
      return await provider.fn()
    } catch (err) {
      lastError = err
      const codeOrStatus = err?.statusCode || err?.code || 'ERR'
      const detail = err?.providerDetail || sanitizeProviderDetail(err?.message)
      failureSummaries.push(detail ? `${provider.name} (${codeOrStatus}): ${detail}` : `${provider.name} (${codeOrStatus})`)
      logger.warn(`${provider.name} delivery attempt failed: ${err.message}`)
    }
  }

  if (lastError && failureSummaries.length > 0) {
    lastError.providerSummary = failureSummaries.join(' | ')
  }
  throw lastError
}
