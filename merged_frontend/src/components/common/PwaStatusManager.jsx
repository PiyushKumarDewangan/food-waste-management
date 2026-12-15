import { useEffect } from 'react'
import { WifiOff, RefreshCw, X, Smartphone, MoreVertical, Share, PlusSquare } from 'lucide-react'
import { usePwa } from '../../context/PwaContext'

/**
 * Global PWA UI overlays:
 * 1. Offline connectivity banner explaining network requirement for account & exchange actions.
 * 2. Service worker update prompt banner when a new build is ready.
 * 3. Manual install guide modal for browsers without native `beforeinstallprompt`.
 */
export default function PwaStatusManager() {
  const {
    isOnline,
    needRefresh,
    updateServiceWorker,
    dismissUpdate,
    showInstallGuide,
    closeInstallGuide,
    installPlatform,
  } = usePwa()

  useEffect(() => {
    if (!showInstallGuide) return
    const handleKey = (e) => {
      if (e.key === 'Escape') closeInstallGuide()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [showInstallGuide, closeInstallGuide])

  return (
    <>
      {/* Offline Connectivity Notice */}
      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-3 left-3 right-3 sm:left-auto sm:right-4 sm:max-w-md z-[60] pb-safe pointer-events-none"
        >
          <div className="pointer-events-auto flex items-start gap-3 rounded-2xl bg-[#1F2937] text-white px-4 py-3 shadow-xl border border-white/10">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FFB74D]/20 text-[#FFB74D]">
              <WifiOff className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-white">You are offline</p>
              <p className="text-[11px] text-gray-300 leading-relaxed mt-0.5">
                Internet connectivity is required for account sign-in and food-exchange operations.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Service Worker Update Available Toast */}
      {needRefresh && (
        <div
          role="alertdialog"
          aria-label="Application update available"
          className={`fixed left-3 right-3 sm:left-auto sm:right-4 sm:max-w-sm z-[65] ${
            !isOnline ? 'bottom-24' : 'bottom-4'
          }`}
        >
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3 shadow-2xl border border-[#2E7D32]/25">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#E8F5E9] text-[#2E7D32]">
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-gray-900">Update available</p>
                <p className="text-[11px] text-gray-500 truncate">
                  Refresh to load the latest FoodShare version.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => updateServiceWorker(true)}
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Update
              </button>
              <button
                type="button"
                onClick={dismissUpdate}
                aria-label="Dismiss update notification"
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Install Instructions Modal (when native beforeinstallprompt is unavailable) */}
      {showInstallGuide && (
        <div
          className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
          onClick={closeInstallGuide}
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
        >
          <div
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-gray-100 p-5 sm:p-6 pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#E8F5E9] text-[#2E7D32] flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <h3 id="pwa-install-guide-title" className="text-base font-bold text-gray-900">
                    Install FoodShare App
                  </h3>
                  <p className="text-xs text-gray-500">
                    Add FoodShare to your home screen for a native app experience.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeInstallGuide}
                aria-label="Close install instructions"
                className="p-1.5 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {installPlatform === 'ios' ? (
              <ol className="space-y-3 text-sm text-gray-700 bg-[#F8FAF7] rounded-2xl p-4 border border-gray-100">
                <li className="flex items-start gap-2.5">
                  <span className="font-bold text-[#2E7D32]">1.</span>
                  <span className="flex items-center gap-1.5 flex-wrap">
                    Tap the <Share className="w-4 h-4 text-[#2E7D32] inline" /> <strong>Share</strong> button in Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-bold text-[#2E7D32]">2.</span>
                  <span className="flex items-center gap-1.5 flex-wrap">
                    Scroll down and tap <PlusSquare className="w-4 h-4 text-[#2E7D32] inline" /> <strong>Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-bold text-[#2E7D32]">3.</span>
                  <span>Tap <strong>Add</strong> in the top-right corner.</span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-3 text-sm text-gray-700 bg-[#F8FAF7] rounded-2xl p-4 border border-gray-100">
                <li className="flex items-start gap-2.5">
                  <span className="font-bold text-[#2E7D32]">1.</span>
                  <span className="flex items-center gap-1.5 flex-wrap">
                    Open Chrome&apos;s menu <MoreVertical className="w-4 h-4 text-[#2E7D32] inline" /> in the top-right corner.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-bold text-[#2E7D32]">2.</span>
                  <span>
                    Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-bold text-[#2E7D32]">3.</span>
                  <span>Confirm by tapping <strong>Install</strong>.</span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={closeInstallGuide}
              className="mt-4 w-full min-h-[44px] rounded-xl bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  )
}
