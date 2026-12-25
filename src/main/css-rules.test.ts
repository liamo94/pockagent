import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const COMPONENTS = 'src/renderer/src/components'

/** Every .tsx under components/, with its path. */
function sources(dir = COMPONENTS): { file: string; text: string }[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sources(path)
    return entry.name.endsWith('.tsx') ? [{ file: path, text: readFileSync(path, 'utf8') }] : []
  })
}

describe('CSS that restyles the whole window', () => {
  // A `group-has-[[data-state=open]]` on each sidebar row was a `:has()` on 3,000 elements with
  // 3,000 chats: anything that opened or closed anywhere (a tooltip, ⌘K, a select) made Chromium
  // check them all again and restyle every row, 200 ms a key typed in ⌘K (DECISIONS: A change in
  // one corner restyles only that corner). Set a data attribute from the state you already have.
  it('has no group-has- on data-state', () => {
    const found = sources().filter(({ text }) => /group-has-\[\[data-state/.test(text))
    expect(found.map((f) => f.file)).toEqual([])
  })
})
