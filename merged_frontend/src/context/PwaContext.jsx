import { createContext, useContext, useEffect, useRef, useState, useCallback, useMemo } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'

const PwaContext = createContext(null)

function checkIsStandalone() {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    window.navigator.standalone === true
  )
}

function detectInstallPlatform() {
  if (typeof navigator === 'undefined') return 'desktop'
  const ua = navigator.userAgent || ''
  if (/iPad|iPhone|iPod/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/i.test(ua))) {
    return 'ios'
  }
  if (/Android/i.test(ua)) {
    return 'android'
  }
  return 'desktop'
}

/**
 * Manages PWA installation (`beforeinstallprompt` / `appinstalled` / standalone check),
 * service worker registration & update prompts, and online/offline connectivity status.
 */
export function PwaProvider({ children }) {
  const deferredPromptRef = useRef(null)
  const [canInstall, setCanInstall] = useState(false)
  const [isInstalled, setIsInstalled] = useState(() => checkIsStandalone())
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  )
  const [showInstallGuide, setShowInstallGuide] = useState(false)
  const [installPlatform] = useState(() => detectInstallPlatform())

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(swUrl, registration) {
      if (!registration) return

      // Periodically check for service worker updates while app is open
      const interval = setInterval(() => {
        if (navigator.onLine) {
          registration.update().catch(() => {})
        }
      }, 30 * 60 * 1000)

      // Check for updates when user brings the installed app back to foreground
      const handleVisibility = () => {
        if (document.visibilityState === 'visible' && navigator.onLine) {
          registration.update().catch(() => {})
        }
      }
      document.addEventListener('visibilitychange', handleVisibility)

      return () => {
        clearInterval(interval)
        document.removeEventListener('visibilitychange', handleVisibility)
      }
    },
    onRegisterError(error) {
      console.warn('Service worker registration error:', error)
    },
  })

  // Listen for native Android install prompt and appinstalled lifecycle events
  useEffect(() => {
    const mediaQuery = window.matchMedia('(display-mode: standalone)')

    const handleDisplayModeChange = (e) => {
      if (e.matches || checkIsStandalone()) {
        setIsInstalled(true)
        setCanInstall(false)
        deferredPromptRef.current = null
      }
    }

    const handleBeforeInstallPrompt = (e) => {
      e.preventDefault()
      deferredPromptRef.current = e
      if (!checkIsStandalone()) {
        setCanInstall(true)
      }
    }

    const handleAppInstalled = () => {
      deferredPromptRef.current = null
      setCanInstall(false)
      setIsInstalled(true)
      setShowInstallGuide(false)
    }

    mediaQuery.addEventListener?.('change', handleDisplayModeChange)
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleAppInstalled)

    return () => {
      mediaQuery.removeEventListener?.('change', handleDisplayModeChange)
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
    }
  }, [])

  // Track online / offline transitions
  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  const promptInstall = useCallback(async () => {
    const promptEvent = deferredPromptRef.current
    if (!promptEvent) {
      setShowInstallGuide(true)
      return { outcome: 'manual_guide' }
    }

    try {
      await promptEvent.prompt()
      const choiceResult = await promptEvent.userChoice
      deferredPromptRef.current = null
      setCanInstall(false)
      if (choiceResult?.outcome === 'accepted') {
        setIsInstalled(true)
      }
      return choiceResult
    } catch {
      setShowInstallGuide(true)
      return { outcome: 'error' }
    }
  }, [])

  const openInstallGuide = useCallback(() => setShowInstallGuide(true), [])
  const closeInstallGuide = useCallback(() => setShowInstallGuide(false), [])
  const dismissUpdate = useCallback(() => setNeedRefresh(false), [setNeedRefresh])
  const dismissOfflineReady = useCallback(() => setOfflineReady(false), [setOfflineReady])

  const value = useMemo(
    () => ({
      isInstalled,
      canInstall,
      isOnline,
      needRefresh,
      offlineReady,
      updateServiceWorker,
      dismissUpdate,
      dismissOfflineReady,
      promptInstall,
      showInstallGuide,
      openInstallGuide,
      closeInstallGuide,
      installPlatform,
    }),
    [
      isInstalled,
      canInstall,
      isOnline,
      needRefresh,
      offlineReady,
      updateServiceWorker,
      dismissUpdate,
      dismissOfflineReady,
      promptInstall,
      showInstallGuide,
      openInstallGuide,
      closeInstallGuide,
      installPlatform,
    ]
  )

  return <PwaContext.Provider value={value}>{children}</PwaContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function usePwa() {
  const ctx = useContext(PwaContext)
  if (!ctx) {
    throw new Error('usePwa must be used within a PwaProvider')
  }
  return ctx
}

export default PwaContext
