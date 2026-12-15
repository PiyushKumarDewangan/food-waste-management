import { Download, Smartphone } from 'lucide-react'
import { usePwa } from '../../context/PwaContext'
import { useIsMobile } from '../../utils/deviceHelper'

/**
 * Renders an Install App button when native installation is available (`beforeinstallprompt`),
 * or a mobile-only "How to Install" helper when the browser lacks native prompt support.
 * Automatically hidden once FoodShare is already installed / running in standalone mode.
 */
export default function InstallAppButton({ variant = 'sidebar', onAction }) {
  const { isInstalled, canInstall, promptInstall, openInstallGuide } = usePwa()
  const isMobile = useIsMobile()

  // Never show install controls once installed or running standalone
  if (isInstalled) return null

  // Do not render an inert button on desktop browsers when native prompt is unavailable
  if (!canInstall && !isMobile) return null

  const handleClick = async () => {
    if (onAction) onAction()
    if (canInstall) {
      await promptInstall()
    } else {
      openInstallGuide()
    }
  }

  const label = canInstall ? 'Install App' : 'How to Install App'
  const Icon = canInstall ? Download : Smartphone

  if (variant === 'navbar') {
    return (
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex items-center gap-1.5 rounded-full border border-[#2E7D32]/30 bg-[#E8F5E9] px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#2E7D32] hover:bg-[#2E7D32] hover:text-white transition-colors cursor-pointer shrink-0"
      >
        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </button>
    )
  }

  if (variant === 'mobile-menu') {
    return (
      <button
        type="button"
        onClick={handleClick}
        className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full border border-[#2E7D32] bg-[#E8F5E9] px-5 py-2.5 text-sm font-semibold text-[#2E7D32] hover:bg-[#2E7D32] hover:text-white transition-colors cursor-pointer"
      >
        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </button>
    )
  }

  // Default: 'sidebar'
  return (
    <button
      type="button"
      onClick={handleClick}
      className="w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-[#2E7D32] bg-[#E8F5E9]/70 hover:bg-[#E8F5E9] transition-colors cursor-pointer"
    >
      <Icon className="w-4 h-4 text-[#2E7D32] shrink-0" aria-hidden="true" />
      <span>{canInstall ? 'Install FoodShare App' : 'Install App Guide'}</span>
    </button>
  )
}
