import { createHash } from 'node:crypto'

/**
 * The recovery code (7.17): the database key written out for you to keep, in your password manager
 * or on paper, so a new Mac or a lost Keychain entry doesn't lose every chat. It's the key's 32
 * bytes plus 3 bytes of checksum, in Crockford's base32: 56 characters in 14 groups of 4, no I, L,
 * O or U, so nothing reads as something else. The checksum catches a typo before it's tried.
 */

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const KEY_BYTES = 32
const CHECK_BYTES = 3
const LENGTH = ((KEY_BYTES + CHECK_BYTES) * 8) / 5
const GROUP = 4

const checksum = (key: Buffer): Buffer => createHash('sha256').update(key).digest().subarray(0, CHECK_BYTES)

/** The code for `key` (64 hex characters), grouped: `K7QM-3XPA-…`. */
export function recoveryCode(key: string): string {
  if (!/^[0-9a-f]{64}$/.test(key)) throw new Error('A database key is 64 hex characters.')
  const bytes = Buffer.from(key, 'hex')
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of Buffer.concat([bytes, checksum(bytes)])) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
    value &= (1 << bits) - 1
  }
  return out.match(new RegExp(`.{1,${GROUP}}`, 'g'))!.join('-')
}

/** Crockford's base32 reads these as the digits they look like. */
const LOOKALIKES: Record<string, string> = { O: '0', I: '1', L: '1' }

/**
 * The database key from a code you typed or pasted. Case, spaces and dashes don't matter. The key
 * itself (64 hex characters, as the SQLCipher notes in DECISIONS.md show it) works too. Throws a
 * sentence to show you when it isn't one.
 */
export function keyFromRecoveryCode(input: string): string {
  const typed = input.replace(/[\s-]/g, '')
  if (/^[0-9a-fA-F]{64}$/.test(typed)) return typed.toLowerCase()
  const code = typed.toUpperCase().replace(/[OIL]/g, (c) => LOOKALIKES[c]!)
  if (code.length !== LENGTH) {
    throw new Error(`A recovery code has ${LENGTH} letters and numbers. This has ${code.length}.`)
  }
  const wrong = [...code].find((c) => !ALPHABET.includes(c))
  if (wrong) throw new Error(`A recovery code has no “${wrong}”. Check that character.`)
  const bytes: number[] = []
  let bits = 0
  let value = 0
  for (const c of code) {
    value = (value << 5) | ALPHABET.indexOf(c)
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
    value &= (1 << bits) - 1
  }
  const key = Buffer.from(bytes.slice(0, KEY_BYTES))
  if (!checksum(key).equals(Buffer.from(bytes.slice(KEY_BYTES)))) {
    throw new Error('That recovery code has a typo somewhere. Check it against the one you saved.')
  }
  return key.toString('hex')
}
