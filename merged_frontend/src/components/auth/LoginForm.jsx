import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { Mail, Leaf } from 'lucide-react'
import Input from '../ui/Input.jsx'
import PasswordInput from '../ui/PasswordInput.jsx'
import Checkbox from '../ui/Checkbox.jsx'
import Button from '../ui/Button.jsx'
import { validateIdentifier } from '../../utils/validation'
import { useAuth } from '../../context/AuthContext.jsx'
import { getDashboardRouteByRole } from '../../utils/constants'

const initialForm = { identifier: '', password: '', rememberMe: false }

export default function LoginForm() {
  const navigate = useNavigate()
  const { login } = useAuth()
  const [form, setForm] = useState(initialForm)
  const [errors, setErrors] = useState({})
  const [loading, setLoading] = useState(false)
  const [formError, setFormError] = useState('')

  const handleChange = (field) => (e) => {
    const value = field === 'rememberMe' ? e.target.checked : e.target.value
    setForm((prev) => ({ ...prev, [field]: value }))
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: '' }))
  }

  const validate = () => {
    const nextErrors = {}
    const identifierError = validateIdentifier(form.identifier)
    if (identifierError) nextErrors.identifier = identifierError
    if (!form.password) nextErrors.password = 'Password is required.'
    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setFormError('')
    if (!validate()) return

    setLoading(true)
    try {
      const loggedInUser = await login(form.identifier, form.password, form.rememberMe)
      navigate(getDashboardRouteByRole(loggedInUser?.role), { replace: true })
    } catch (err) {
      setFormError(err.message || 'Unable to log in. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="bg-white rounded-2xl shadow-card border border-borderc/60 px-5 sm:px-8 py-7 sm:py-9">
      <div className="flex flex-col items-center text-center mb-6">
        <span className="flex items-center justify-center w-11 h-11 rounded-xl bg-primary/10 mb-3">
          <Leaf className="w-5 h-5 text-primary" aria-hidden="true" />
        </span>
        <h1 className="text-xl font-bold text-ink">Welcome back</h1>
        <p className="text-sm text-gray-500 mt-1">Log in to continue making a difference.</p>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <Input
          id="identifier"
          label="Email or phone number"
          icon={Mail}
          type="text"
          placeholder="you@example.com"
          value={form.identifier}
          onChange={handleChange('identifier')}
          error={errors.identifier}
          required
        />

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="password" className="text-sm font-medium text-ink">
              Password <span className="text-primary">*</span>
            </label>
            <Link to="/forgot-password" className="text-xs font-medium text-primary hover:underline">
              Forgot password?
            </Link>
          </div>
          <PasswordInput
            id="password"
            placeholder="Enter your password"
            value={form.password}
            onChange={handleChange('password')}
            error={errors.password}
          />
        </div>

        <Checkbox
          id="rememberMe"
          label="Remember me"
          checked={form.rememberMe}
          onChange={handleChange('rememberMe')}
        />

        {formError && (
          <p role="alert" className="text-xs text-red-500 bg-red-50 border border-red-100 rounded-lg px-3 py-2">
            {formError}
          </p>
        )}

        <Button type="submit" variant="primary" className="w-full justify-center" loading={loading}>
          Log in →
        </Button>
      </form>

      <p className="text-center text-sm text-gray-500 mt-6">
        Don&apos;t have an account?{' '}
        <Link to="/register/account" className="text-primary font-semibold hover:underline">
          Create account
        </Link>
      </p>
    </div>
  )
}
