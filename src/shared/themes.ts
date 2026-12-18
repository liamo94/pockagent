/**
 * The themes, in the order Settings and ⌘K show them. Each is a CSS file of variables in
 * renderer/src/themes/<id>.css, imported in styles.css. To add one: copy a theme's file, rename
 * its selector, change the values, import it, and add it here. core/themes.test.ts checks every
 * theme's text and controls against WCAG AA.
 */
export const THEMES = [
  { id: 'pockagent', name: 'pockagent', colour: '#ef3d3f', about: 'Black and white with the red of the cap' },
  { id: 'mangle', name: 'Mangle', colour: '#33c799', about: "Mangle's teal on neutral greys" },
  { id: 'eqipd', name: 'eqipd', colour: '#85dcb0', about: "eqipd's mint and teal, coral links" },
  { id: 'channelloop', name: 'ChannelLoop', colour: '#f6c73b', about: "ChannelLoop's yellow and neutral greys" },
  { id: 'drawzilla', name: 'drawzilla', colour: '#3b82f6', about: "drawzilla's blue, pink links" },
] as const

export type ThemeId = (typeof THEMES)[number]['id']

export const THEME_IDS = THEMES.map((t) => t.id) as [ThemeId, ...ThemeId[]]

export const THEME_NAMES = Object.fromEntries(THEMES.map((t) => [t.id, t.name])) as Record<ThemeId, string>
