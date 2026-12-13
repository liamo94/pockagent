import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { shortcutTools, SHORTCUT_OUTPUT_CHARS, type RunShortcuts } from './shortcuts'

const signal = new AbortController().signal

/** A fake `shortcuts` command with two shortcuts; `run` writes `output` where it's asked to. */
function fake(output: string | null) {
  const calls: string[][] = []
  const run: RunShortcuts = async (args) => {
    calls.push(args)
    if (args[0] === 'list') return 'Morning brief\nTranslate\n-v\n'
    const input = args.indexOf('--input-path')
    if (input >= 0) calls.push(['input', readFileSync(args[input + 1]!, 'utf8')])
    const out = args[args.indexOf('--output-path') + 1]!
    if (output !== null) await import('node:fs/promises').then((fs) => fs.writeFile(out, output))
    return ''
  }
  const [list, runOne] = shortcutTools({ run })
  return { list: list!, runOne: runOne!, calls }
}

describe('Apple Shortcuts as tools (9.10)', () => {
  it('lists your shortcuts without asking, and runs one that asks, with text in and text out', async () => {
    const { list, runOne, calls } = fake('Bonjour')
    expect(list.needsApproval).toBe(false)
    expect(await list.execute({}, { signal })).toBe('Morning brief\nTranslate\n-v')
    expect(runOne.needsApproval).toBe(true)
    expect(runOne.readsOutside).toBe(true)
    expect(runOne.scope!({ name: 'Translate' })).toBe('Translate')
    expect(await runOne.scopes!()).toEqual(['Morning brief', 'Translate', '-v'])
    expect(await runOne.execute({ name: 'Translate', input: 'Hello' }, { signal })).toBe('Bonjour')
    expect(calls.find((c) => c[0] === 'run')?.slice(-2)).toEqual(['--', 'Translate'])
    expect(calls).toContainEqual(['input', 'Hello'])
  })

  it('refuses a shortcut you don’t have, says when one gives nothing back, and cuts a long answer', async () => {
    await expect(fake('x').runOne.execute({ name: 'Delete everything' }, { signal })).rejects.toThrow(/no shortcut/)
    expect(await fake(null).runOne.execute({ name: 'Morning brief' }, { signal })).toMatch(/gave nothing back/)
    const long = await fake('a'.repeat(SHORTCUT_OUTPUT_CHARS + 10)).runOne.execute(
      { name: 'Morning brief' },
      { signal },
    )
    expect(long).toMatch(/Cut short/)
  })

  it('passes a name that looks like an option as a name (Review 4)', async () => {
    const { runOne, calls } = fake('ok')
    await runOne.execute({ name: '-v' }, { signal })
    const args = calls.find((c) => c[0] === 'run')!
    expect(args.indexOf('--')).toBe(args.length - 2)
    expect(args.at(-1)).toBe('-v')
  })
})
