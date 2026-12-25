import { useId } from 'react'
import { providerKind } from '@shared/accounts'
import type { ProviderInfo, ProviderLogo as Logo, ProviderId } from '@shared/types'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'

/** The logo of the provider a model came from, also for a key you've since removed (by its kind). */
export function useProviderLogo(providerId: ProviderId | undefined): Logo | undefined {
  return useStore((s) => providerLogo(s.providers, providerId))
}

/** useProviderLogo from a list of providers you already have. */
export function providerLogo(providers: ProviderInfo[], providerId: ProviderId | undefined): Logo | undefined {
  if (!providerId) return undefined
  const kind = providerKind(providerId)
  return (providers.find((p) => p.id === providerId) ?? providers.find((p) => providerKind(p.id) === kind))?.logo
}

/**
 * A provider's logo (12.8) beside its name: decoration for VoiceOver, since the name says it. The
 * data comes with the provider (core/ai/models/providers/). A brand's mark is drawn in its own
 * colours (13.8), its dark version under the dark theme; our own icons in the text colour.
 */
export function ProviderLogo({ logo, className }: { logo: Logo | undefined; className?: string }) {
  // Gradients find their colours by id, so each drawing gets its own: an id shared with a hidden copy
  // (a closed menu's) would draw nothing.
  const id = `logo${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const classes = cn('size-3.5 shrink-0', className)
  if (logo?.brand) {
    // The markup is ours, from the provider definitions in core (logo.test.ts checks it's only
    // shapes and gradients): nothing from a plugin, a server or a chat reaches it.
    const { viewBox, light, dark } = logo.brand
    const markup = (svg: string, theme: string): { __html: string } => ({ __html: svg.replaceAll('{id}', id + theme) })
    return (
      <svg viewBox={viewBox} aria-hidden className={classes}>
        <g className={dark ? 'dark:hidden' : undefined} dangerouslySetInnerHTML={markup(light, 'l')} />
        {dark && <g className="hidden dark:inline" dangerouslySetInnerHTML={markup(dark, 'd')} />}
      </svg>
    )
  }
  if (!logo?.d) return null
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={classes}>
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
