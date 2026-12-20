/**
 * The locale dates, times and numbers are written in (13.15): your Mac's first language, as main
 * reads it with `app.getPreferredSystemLanguages()`. The app carries only Chromium's English
 * strings, and Chromium's locale falls back to English without its own, so `navigator.language` and
 * every Intl default would be English for everyone. Code that writes a date or a number for you
 * passes `locale()` instead of leaving it out (src/main/packaging.test.ts checks). Main sets it at
 * startup and hands it to the window's preload script as a command-line switch.
 */

let current: string | undefined

/** The switch main adds to the window's renderer, and preload reads. */
export const LOCALE_SWITCH = '--pockagent-locale='

/** `locale` if Intl knows it, else undefined (Intl's default). */
function known(locale: string | undefined): string | undefined {
  if (!locale) return undefined
  try {
    return Intl.getCanonicalLocales(locale)[0]
  } catch {
    return undefined
  }
}

export function setLocale(locale: string | undefined): void {
  current = known(locale)
}

/** Your Mac's first language, e.g. "fr-FR"; undefined before it's set. */
export const locale = (): string | undefined => current

/** The switch for a window's renderer, for its `additionalArguments`. */
export const localeSwitch = (): string[] => (current ? [`${LOCALE_SWITCH}${current}`] : [])

/** The locale in a renderer's command line, from main's switch. */
export const localeFrom = (argv: string[]): string | undefined =>
  known(argv.find((arg) => arg.startsWith(LOCALE_SWITCH))?.slice(LOCALE_SWITCH.length))
