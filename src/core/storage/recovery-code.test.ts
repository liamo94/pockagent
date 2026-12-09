import { describe, expect, it } from 'vitest'
import { newDatabaseKey } from './encryption'
import { keyFromRecoveryCode, recoveryCode } from './recovery-code'

describe('recovery code', () => {
  it('writes a key as 14 groups of 4 and reads it back', () => {
    for (let i = 0; i < 50; i++) {
      const key = newDatabaseKey()
      const code = recoveryCode(key)
      expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){13}[0-9A-HJKMNP-TV-Z]{4}$/)
      expect(keyFromRecoveryCode(code)).toBe(key)
    }
  })

  it('ignores case, spaces and dashes, and reads O, I and L as digits', () => {
    const key = '00'.repeat(32)
    const code = recoveryCode(key)
    expect(code.startsWith('0000-0000')).toBe(true)
    const typed = code.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o')
    expect(keyFromRecoveryCode(` ${typed}\n`)).toBe(key)
    expect(keyFromRecoveryCode(code.replace(/1/g, 'l'))).toBe(key)
  })

  it('takes the raw key too', () => {
    const key = newDatabaseKey()
    expect(keyFromRecoveryCode(key.toUpperCase())).toBe(key)
  })

  it('says what’s wrong with a code that isn’t one', () => {
    const code = recoveryCode(newDatabaseKey())
    expect(() => keyFromRecoveryCode(code.slice(0, -2))).toThrow('56 letters and numbers. This has 54')
    expect(() => keyFromRecoveryCode(`${code.slice(0, -1)}U`)).toThrow('no “U”')
    // One character changed: the checksum catches it.
    const last = code.at(-1) === 'A' ? 'B' : 'A'
    expect(() => keyFromRecoveryCode(code.slice(0, -1) + last)).toThrow('has a typo')
    const swapped = code.charAt(1) + code.charAt(0) + code.slice(2)
    if (swapped !== code) expect(() => keyFromRecoveryCode(swapped)).toThrow('has a typo')
  })

  it('refuses something that isn’t a key', () => {
    expect(() => recoveryCode('not a key')).toThrow('64 hex characters')
  })
})
