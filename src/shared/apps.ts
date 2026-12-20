import type { AppRef } from './types'
import { locale } from './locale'

/**
 * The apps on this Mac (10.2), from Spotlight's `mdfind -attr kMDItemCFBundleIdentifier -attr
 * kMDItemDisplayName`: a line each, the path then each attribute. Apps inside another app's bundle
 * (Xcode's Simulator, helpers) are left out, as is one Spotlight has no bundle ID for. By name.
 */
export function parseInstalledApps(listing: string): AppRef[] {
  const apps = new Map<string, AppRef>()
  for (const line of listing.split('\n')) {
    const path = line.split('   kMDItem')[0]?.trim() ?? ''
    const bundleId = /kMDItemCFBundleIdentifier = (\S+)/.exec(line)?.[1]
    const name = /kMDItemDisplayName = (.+?)(?:\s{3}kMDItem|$)/
      .exec(line)?.[1]
      ?.trim()
      .replace(/\.app$/, '')
    if (!bundleId || bundleId === '(null)' || !name || /\.app\/.+\.app$/.test(path)) continue
    if (!apps.has(bundleId)) apps.set(bundleId, { bundleId, name })
  }
  return [...apps.values()].sort((a, b) => a.name.localeCompare(b.name, locale()))
}
