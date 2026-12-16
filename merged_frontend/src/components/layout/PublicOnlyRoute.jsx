import { Navigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import { getDashboardRouteByRole } from '../../utils/constants'
import AuthLoadingScreen from './AuthLoadingScreen.jsx'

/**
 * Wraps public entry routes (/ and /login).
 * - While AuthContext checks for a valid refresh cookie, shows a loading screen
 *   so authenticated users do not see a flash of the landing page.
 * - Authenticated users are redirected straight to their role-based dashboard.
 * - Unauthenticated users see the wrapped public page normally.
 */
export default function PublicOnlyRoute({ children }) {
  const { isAuthenticated, isLoading, user } = useAuth()

  if (isLoading) {
    return <AuthLoadingScreen />
  }

  if (isAuthenticated && user?.role) {
    return <Navigate to={getDashboardRouteByRole(user.role)} replace />
  }

  return children
}
