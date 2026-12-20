import { afterEach, describe, expect, it } from 'vitest'
import { LOCALE_SWITCH, locale, localeFrom, localeSwitch, setLocale } from './locale'

afterEach(() => setLocale(undefined))

describe('locale', () => {
  it('reads the switch main gives the window', () => {
    expect(localeSwitch()).toEqual([])
    setLocale('fr-FR')
    expect(localeFrom(['electron', ...localeSwitch()])).toBe('fr-FR')
    expect(localeFrom(['electron', `${LOCALE_SWITCH}fr-FR`])).toBe('fr-FR')
    expect(localeFrom(['electron', `${LOCALE_SWITCH}en_GB`])).toBeUndefined()
    expect(localeFrom(['electron'])).toBeUndefined()
  })

  it('keeps only a locale Intl knows, written its way', () => {
    setLocale('de-de')
    expect(locale()).toBe('de-DE')
    setLocale('not a locale')
    expect(locale()).toBeUndefined()
  })
})
