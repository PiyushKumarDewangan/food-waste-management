import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react'
import authService from '../services/authService'
import { setAccessTokenGetter, setUnauthorizedHandler } from '../services/apiClient'

const AuthContext = createContext(null)

/**
 * Single source of truth for "who is logged in".
 *
 * The access token is kept ONLY in React state (via a ref, for apiClient to
 * read synchronously) — never in localStorage — to keep it out of reach of
 * XSS. The refresh token is an httpOnly cookie the frontend never touches
 * directly; see food-share-backend authController.js for how it's issued.
 */
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [accessToken, setAccessTokenState] = useState(null)
  const [isLoading, setIsLoading] = useState(true) // true while we attempt silent session restore

  // apiClient is a plain module (no React), so it reads the current token
  // through a ref rather than a prop/closure that could go stale.
  const accessTokenRef = useRef(null)
  const refreshPromiseRef = useRef(null)

  const setSession = useCallback((nextUser, nextAccessToken) => {
    accessTokenRef.current = nextAccessToken
    setAccessTokenState(nextAccessToken)
    setUser(nextUser)
  }, [])

  const clearSession = useCallback(() => {
    accessTokenRef.current = null
    setAccessTokenState(null)
    setUser(null)
  }, [])

  // Share one in-flight refresh call across concurrent 401s (or StrictMode double-mounts)
  // so refresh token rotation never triggers false reuse detection.
  const performRefresh = useCallback(async () => {
    if (!refreshPromiseRef.current) {
      refreshPromiseRef.current = authService
        .refresh()
        .then(async (result) => {
          const nextAccessToken = result?.data?.accessToken || null
          let nextUser = result?.data?.user || null

          if (nextAccessToken && !nextUser) {
            accessTokenRef.current = nextAccessToken
            const meResult = await authService.getMe()
            nextUser = meResult?.data?.user || null
          }

          if (!nextAccessToken || !nextUser) {
            throw new Error('Unable to restore authenticated user session.')
          }

          setSession(nextUser, nextAccessToken)
          return { ...result, data: { ...result?.data, user: nextUser, accessToken: nextAccessToken } }
        })
        .catch((err) => {
          clearSession()
          throw err
        })
        .finally(() => {
          refreshPromiseRef.current = null
        })
    }
    return refreshPromiseRef.current
  }, [setSession, clearSession])

  useEffect(() => {
    setAccessTokenGetter(() => accessTokenRef.current)
  }, [])

  // Registers a handler apiClient calls whenever a request comes back 401.
  // It tries a deduplicated silent refresh + retry once; if that fails, the
  // session is cleared and the error propagates normally.
  useEffect(() => {
    setUnauthorizedHandler(async (retryOriginalRequest) => {
      await performRefresh()
      return retryOriginalRequest()
    })
  }, [performRefresh])

  // On first load, silently attempt to restore a session from the httpOnly
  // refresh cookie (if the user has a still-valid cookie from an earlier visit).
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        await performRefresh()
      } catch {
        // No valid session — this is the normal "not logged in" case, not an error to surface.
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [performRefresh])

  const login = useCallback(
    async (identifier, password, rememberMe = false) => {
      const result = await authService.login({ identifier, password, rememberMe })
      setSession(result.data.user, result.data.accessToken)
      return result.data.user
    },
    [setSession]
  )

  const logout = useCallback(async () => {
    try {
      await authService.logout()
    } catch {
      // Clear local session state even if network request fails
    } finally {
      clearSession()
    }
  }, [clearSession])

  const updateUser = useCallback((updatedFieldsOrUser) => {
    setUser((prev) => {
      if (!prev) return updatedFieldsOrUser
      if (typeof updatedFieldsOrUser === 'function') {
        return updatedFieldsOrUser(prev)
      }
      return { ...prev, ...updatedFieldsOrUser }
    })
  }, [])

  const value = {
    user,
    accessToken,
    isAuthenticated: !!user,
    isLoading,
    login,
    logout,
    updateUser,
    setSession, // exposed so register flows can log the user in immediately after signup (donor case)
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider')
  return ctx
}

export default AuthContext
