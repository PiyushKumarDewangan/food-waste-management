import { createContext, useContext, useMemo, useState, useCallback } from 'react'

const RegistrationContext = createContext(null)

const initialState = {
  // Step 1 — account details
  fullName: '',
  email: '',
  countryCode: '+254',
  phone: '',
  password: '',
  confirmPassword: '',
  city: '',
  termsAccepted: false,

  // Step 2 — mandatory email OTP verification
  emailVerified: false,
  verifiedEmail: '',
  emailVerificationToken: '',
  otpExpiresAt: 0,
  otpCooldownUntil: 0,

  // Step 3 — role
  role: '', // 'donor' | 'receiver' | 'volunteer'

  // Step 4 — donor fields
  donorType: 'individual',
  organizationName: '',
  pickupAddress: '',
  pickupAvailability: '',
  foodSafetyAccepted: false,

  // Step 4 — receiver fields
  contactPerson: '',
  organizationAddress: '',
  storageCapacity: '',
  operatingHours: '',
  verificationDocument: null,

  // Step 4 — volunteer fields
  availableDays: [],
  preferredTime: '',
  serviceRadius: '',
  transportType: '',
  vehicleNumber: '',
  guidelinesAccepted: false,
}

// Tracks how far the user has actually progressed so direct URL access to a
// later step can be blocked/redirected cleanly.
const STEP_ORDER = ['account', 'verify-email', 'role', 'details', 'complete']

export function RegistrationProvider({ children }) {
  const [data, setData] = useState(initialState)
  const [completedSteps, setCompletedSteps] = useState([])
  const [submissionResult, setSubmissionResult] = useState(null)

  const [verifiedEmailState, setVerifiedEmailState] = useState('')

  const updateFields = useCallback((fields) => {
    setData((prev) => {
      const next = { ...prev, ...fields }
      if (Object.prototype.hasOwnProperty.call(fields, 'email')) {
        const prevEmail = String(prev.verifiedEmail || '').trim().toLowerCase()
        const incomingEmail = String(fields.email || '').trim().toLowerCase()
        if (prevEmail && incomingEmail !== prevEmail) {
          next.emailVerified = false
          next.verifiedEmail = ''
          next.emailVerificationToken = ''
          next.otpExpiresAt = 0
        }
      }
      return next
    })
    if (Object.prototype.hasOwnProperty.call(fields, 'verifiedEmail')) {
      setVerifiedEmailState(String(fields.verifiedEmail || '').trim().toLowerCase())
    }
    if (Object.prototype.hasOwnProperty.call(fields, 'email')) {
      const incoming = String(fields.email || '').trim().toLowerCase()
      if (verifiedEmailState && incoming !== verifiedEmailState) {
        setVerifiedEmailState('')
        setCompletedSteps((prev) => prev.filter((k) => k === 'account'))
      }
    }
  }, [verifiedEmailState])

  const markStepComplete = useCallback((stepKey) => {
    setCompletedSteps((prev) => (prev.includes(stepKey) ? prev : [...prev, stepKey]))
  }, [])

  const canAccessStep = useCallback(
    (stepKey) => {
      const index = STEP_ORDER.indexOf(stepKey)
      if (index <= 0) return true
      const previousStep = STEP_ORDER[index - 1]
      if (!completedSteps.includes(previousStep)) return false
      if (stepKey === 'role' || stepKey === 'details') {
        return Boolean(data.emailVerified && data.emailVerificationToken)
      }
      return true
    },
    [completedSteps, data.emailVerified, data.emailVerificationToken]
  )

  const clearDraftCredentials = useCallback(() => {
    setData((prev) => ({
      ...initialState,
      role: prev.role,
    }))
    setVerifiedEmailState('')
  }, [])

  const resetRegistration = useCallback(() => {
    setData(initialState)
    setCompletedSteps([])
    setSubmissionResult(null)
    setVerifiedEmailState('')
  }, [])

  const value = useMemo(
    () => ({
      data,
      updateFields,
      completedSteps,
      markStepComplete,
      canAccessStep,
      clearDraftCredentials,
      resetRegistration,
      submissionResult,
      setSubmissionResult,
    }),
    [
      data,
      updateFields,
      completedSteps,
      markStepComplete,
      canAccessStep,
      clearDraftCredentials,
      resetRegistration,
      submissionResult,
    ]
  )

  return <RegistrationContext.Provider value={value}>{children}</RegistrationContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useRegistration() {
  const ctx = useContext(RegistrationContext)
  if (!ctx) throw new Error('useRegistration must be used within a RegistrationProvider')
  return ctx
}

export default RegistrationContext
