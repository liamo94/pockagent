import { providerKind } from '@shared/accounts'
import type { ProviderLogo as Logo, ProviderId } from '@shared/types'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'

/** The logo of the provider a model came from, also for a key you've since removed (by its kind). */
export function useProviderLogo(providerId: ProviderId | undefined): Logo | undefined {
  return useStore((s) => {
    if (!providerId) return undefined
    const kind = providerKind(providerId)
    return (s.providers.find((p) => p.id === providerId) ?? s.providers.find((p) => providerKind(p.id) === kind))?.logo
  })
}

/**
 * A provider's logo (12.8), in the text colour, beside its name: decoration for VoiceOver, since
 * the name says it. The data comes with the provider (core/ai/models/providers/).
 */
export function ProviderLogo({ logo, className }: { logo: Logo | undefined; className?: string }) {
  if (!logo?.d) return null
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn('size-3.5 shrink-0', className)}>
      {logo.lines ? (
        <path
          d={logo.d}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <path d={logo.d} fill="currentColor" fillRule="evenodd" />
      )}
    </svg>
  )
}
