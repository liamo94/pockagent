import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { exportScript, macDocuments, textContentOf, type RunProgram } from './mac-documents'

describe('mac documents (8.11)', () => {
  it('reads the text Spotlight printed, escapes and all', () => {
    const output = [
      "Imported '/tmp/x/a.rtf' of type 'public.rtf' with plugIn /System/Library/Spotlight/RichText.mdimporter.",
      '{',
      '    kMDItemTextContent = "Caf\\U00e9 \\Ud83d\\Ude00 \\"quoted\\" back\\\\slash\\ttab\\nnext";',
      '    kMDItemTitle = "<null>";',
      '}',
    ].join('\n')
    expect(textContentOf(output)).toBe('Café 😀 "quoted" back\\slash\ttab\nnext')
    expect(textContentOf('    kMDItemTextContent = Plain;')).toBe('Plain')
    expect(textContentOf('{\n    kMDItemTitle = "<null>";\n}')).toBe('')
  })

  it('has the app export the file, with the paths as arguments, quitting it only if it wasn’t open', async () => {
    expect(exportScript('Numbers', 'Microsoft Excel')).toContain(
      'export opened to (POSIX file (item 1 of argv)) as Microsoft Excel',
    )
    const calls: string[][] = []
    const run: RunProgram = vi.fn(async (file, args) => {
      calls.push([file, ...args])
      // Not running before, so it's quit afterwards.
      if (file === '/usr/bin/pgrep') throw new Error('exit 1')
      if (file === '/usr/bin/osascript') {
        const { writeFile } = await import('node:fs/promises')
        await writeFile(args[2]!, 'exported')
      }
      return ''
    })
    const done = await macDocuments(run).exportWith('Numbers', new Uint8Array([1]), 'Budget 2024.xls')
    expect(done.name).toBe('Budget 2024.xlsx')
    expect(new TextDecoder().decode(done.data)).toBe('exported')
    expect(calls[0]).toEqual(['/usr/bin/open', '-Ra', 'Numbers'])
    expect(calls[1]).toEqual(['/usr/bin/pgrep', '-x', 'Numbers'])
    // Opened as Finder opens it, under a name of its own the script then looks for.
    const [, , , , source] = calls[2]!
    expect(calls[2]!.slice(0, 4)).toEqual(['/usr/bin/open', '-g', '-a', 'Numbers'])
    const opened = source!
      .split('/')
      .at(-1)!
      .replace(/\.xls$/, '')
    expect(opened).toMatch(/^pockagent-[0-9a-f]{8}$/)
    expect(calls[3]!.slice(3).map((a) => a.split('/').at(-1))).toEqual(['Budget 2024.xlsx', opened, 'quit'])
  })

  // Compiling reads each app's dictionary without opening it, so a mistake in the script shows here.
  it.runIf(process.platform === 'darwin' && existsSync('/Applications/Numbers.app'))(
    'writes AppleScript the apps compile',
    () => {
      for (const [app, as] of [
        ['Pages', 'Microsoft Word'],
        ['Numbers', 'Microsoft Excel'],
        ['Keynote', 'Microsoft PowerPoint'],
      ] as const) {
        if (!existsSync(`/Applications/${app}.app`)) continue
        execFileSync('osacompile', ['-e', exportScript(app, as), '-o', join(tmpdir(), `pockagent-${app}.scpt`)])
      }
    },
  )

  it('says what to do when the app is missing or not allowed', async () => {
    const missing: RunProgram = async () => {
      throw new Error('Unable to find application named Pages')
    }
    await expect(macDocuments(missing).exportWith('Pages', new Uint8Array(), 'a.pages')).rejects.toThrow(
      'Pages isn’t on this Mac',
    )
    const refused: RunProgram = async (file) => {
      if (file !== '/usr/bin/osascript') return ''
      throw Object.assign(new Error('failed'), {
        stderr: '23:40: execution error: Not authorized to send Apple events to Pages. (-1743)',
      })
    }
    await expect(macDocuments(refused).exportWith('Pages', new Uint8Array(), 'a.pages')).rejects.toThrow(
      'pockagent isn’t allowed to control Pages. Turn it on in System Settings › Privacy & Security › Automation',
    )
    // A welcome screen on its first launch waits for a click, until the export times out.
    const waiting: RunProgram = async (file) => {
      if (file !== '/usr/bin/osascript') return ''
      throw Object.assign(new Error('timed out'), { killed: true, stderr: '' })
    }
    await expect(macDocuments(waiting).exportWith('Numbers', new Uint8Array(), 'b.xls')).rejects.toThrow(
      'Numbers didn’t finish reading b.xls in 2 minutes. If it’s showing a welcome screen or a message, close it',
    )
  })
})
