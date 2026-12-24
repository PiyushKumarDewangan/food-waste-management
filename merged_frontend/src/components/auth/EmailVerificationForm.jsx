import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { MailCheck, ShieldCheck, RefreshCw, AlertCircle, Clock } from 'lucide-react'
import Button from '../ui/Button.jsx'
import { useRegistration } from '../../context/RegistrationContext.jsx'
import authService from '../../services/authService'

function formatRemaining(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000))
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

export default function EmailVerificationForm() {
  const navigate = useNavigate()
  const { data, updateFields, markStepComplete } = useRegistration()

  const [otp, setOtp] = useState('')
  const [error, setError] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [resending, setResending] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const verifyingRef = useRef(false)

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  const expiryRemainingMs = data.otpExpiresAt ? Math.max(0, data.otpExpiresAt - nowMs) : 0
  const cooldownRemainingSec = data.otpCooldownUntil
    ? Math.max(0, Math.ceil((data.otpCooldownUntil - nowMs) / 1000))
    : 0
  const isExpired = Boolean(data.otpExpiresAt) && expiryRemainingMs <= 0

  // If user navigated back after already verifying this exact email, allow instant forward progression
  useEffect(() => {
    if (
      data.emailVerified &&
      data.emailVerificationToken &&
      data.verifiedEmail &&
      data.verifiedEmail.toLowerCase() === String(data.email || '').trim().toLowerCase()
    ) {
      markStepComplete('verify-email')
    }
  }, [data.emailVerified, data.emailVerificationToken, data.verifiedEmail, data.email, markStepComplete])

  const handleVerify = async (e) => {
    e.preventDefault()
    if (verifyingRef.current || verifying) return

    const cleanOtp = otp.replace(/\D/g, '').trim()
    if (cleanOtp.length !== 6) {
      setError('Please enter the 6-digit verification code sent to your email.')
      return
    }

    verifyingRef.current = true
    setVerifying(true)
    setError('')
    setStatusMessage('')

    try {
      const res = await authService.verifyEmailOtp({
        email: String(data.email || '').trim(),
        otp: cleanOtp,
      })

      const token = res?.data?.emailVerificationToken
      const verifiedEmail = res?.data?.email || String(data.email || '').trim().toLowerCase()

      if (!token) {
        throw new Error('Verification did not return a valid confirmation token. Please try again.')
      }

      updateFields({
        emailVerified: true,
        verifiedEmail,
        emailVerificationToken: token,
      })
      markStepComplete('verify-email')
      navigate('/register/role', { replace: true })
    } catch (err) {
      setError(err.message || 'Invalid verification code. Please check your email and try again.')
    } finally {
      verifyingRef.current = false
      setVerifying(false)
    }
  }

  const handleResendOtp = async () => {
    if (resending || cooldownRemainingSec > 0) return
    setError('')
    setStatusMessage('')
    setResending(true)

    try {
      const res = await authService.resendEmailOtp({
        email: String(data.email || '').trim(),
        fullName: String(data.fullName || '').trim(),
        phone: data.phone ? `${data.countryCode}${data.phone}` : undefined,
      })
      const expiresInSec = Number(res?.data?.expiresInSeconds) || 300
      const cooldownSec = Number(res?.data?.cooldownSeconds) || 60
      const now = Date.now()
      updateFields({
        emailVerified: false,
        verifiedEmail: '',
        emailVerificationToken: '',
        otpExpiresAt: now + expiresInSec * 1000,
        otpCooldownUntil: now + cooldownSec * 1000,
      })
      setOtp('')
      setStatusMessage(res?.message || 'A new 6-digit verification code has been sent to your email.')
    } catch (err) {
      const retryAfter = err.errors?.[0]?.retryAfterSeconds
      if (retryAfter) {
        updateFields({ otpCooldownUntil: Date.now() + Number(retryAfter) * 1000 })
      }
      setError(err.message || 'Unable to resend OTP right now. Please try again shortly.')
    } finally {
      setResending(false)
    }
  }

  const handleEditAccount = () => {
    navigate('/register/account', { replace: true })
  }

  return (
    <div className="bg-white rounded-2xl shadow-card border border-borderc/60 px-5 sm:px-8 py-7 sm:py-9">
      <div className="flex items-start gap-3.5 mb-5">
        <div className="w-11 h-11 rounded-xl bg-emerald-50 text-primary flex items-center justify-center shrink-0">
          <MailCheck className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-ink">Verify your email</h1>
          <p className="text-sm text-gray-500 mt-1 break-words">
            We sent a 6-digit verification code to{' '}
            <strong className="text-ink font-semibold">{data.email}</strong>
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#F8FAF7] border border-borderc/60 text-xs mb-5">
        <span className="inline-flex items-center gap-1.5 text-gray-600 font-medium">
          <Clock className="w-3.5 h-3.5 text-primary shrink-0" />
          {isExpired ? (
            <span className="text-red-600 font-semibold">Code expired — please request a new one</span>
          ) : (
            <span>
              Code expires in{' '}
              <strong className="font-mono text-ink">{formatRemaining(expiryRemainingMs || 300000)}</strong>
            </span>
          )}
        </span>
        <button
          type="button"
          onClick={handleEditAccount}
          className="text-primary font-semibold hover:underline cursor-pointer"
        >
          Change email
        </button>
      </div>

      {statusMessage && (
        <div
          role="status"
          className="mb-4 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-medium text-emerald-800 flex items-center gap-2"
        >
          <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600" />
          <span>{statusMessage}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700 flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleVerify} noValidate className="space-y-4">
        <div>
          <label htmlFor="email-otp" className="block text-sm font-medium text-ink mb-1.5">
            6-Digit Verification Code <span className="text-primary">*</span>
          </label>
          <input
            id="email-otp"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="one-time-code"
            autoFocus
            maxLength={6}
            value={otp}
            onChange={(e) => {
              const cleaned = e.target.value.replace(/\D/g, '').slice(0, 6)
              setOtp(cleaned)
              if (error) setError('')
            }}
            placeholder="••••••"
            className="w-full py-3.5 px-4 text-center font-mono text-2xl sm:text-3xl font-extrabold tracking-[0.35em] rounded-xl border border-borderc bg-white text-ink outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all"
          />
          <p className="mt-1.5 text-[11px] text-gray-500">
            Check your inbox (and spam folder) for an email from FoodShare.
          </p>
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          loading={verifying}
          disabled={verifying || otp.length !== 6 || isExpired}
          className="w-full"
        >
          {verifying ? 'Verifying Code...' : 'Verify Email & Continue →'}
        </Button>
      </form>

      <div className="mt-5 pt-4 border-t border-gray-100 flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs">
        <span className="text-gray-500">Didn&apos;t receive the code?</span>
        <button
          type="button"
          onClick={handleResendOtp}
          disabled={resending || cooldownRemainingSec > 0}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-borderc bg-white text-ink font-semibold hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-primary ${resending ? 'animate-spin' : ''}`} />
          <span>
            {resending
              ? 'Sending...'
              : cooldownRemainingSec > 0
              ? `Resend OTP in ${cooldownRemainingSec}s`
              : 'Resend OTP'}
          </span>
        </button>
      </div>
    </div>
  )
}
