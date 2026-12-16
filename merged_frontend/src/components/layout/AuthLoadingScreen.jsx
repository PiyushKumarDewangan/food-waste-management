import { Leaf } from 'lucide-react'
import LoadingSpinner from '../ui/LoadingSpinner.jsx'

/**
 * Full-screen branded session check loader shown while AuthContext
 * finishes restoring an existing refresh-cookie session.
 */
export default function AuthLoadingScreen() {
  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center bg-[#F8FAF7] px-6 text-center"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-2.5 mb-5">
        <span className="flex items-center justify-center w-11 h-11 rounded-2xl bg-[#2E7D32] shadow-sm">
          <Leaf className="w-6 h-6 text-white" aria-hidden="true" />
        </span>
        <span className="text-2xl font-bold text-[#2E7D32] tracking-tight">FoodShare</span>
      </div>
      <LoadingSpinner size="w-7 h-7" />
      <p className="mt-3 text-xs font-medium text-gray-500">Restoring your session...</p>
    </div>
  )
}
