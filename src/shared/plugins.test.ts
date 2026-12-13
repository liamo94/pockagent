import { describe, expect, it } from 'vitest'
import { fillCommand, parseCommandFile, typedCommand } from './plugins'
import { pluginCommands } from './slash-commands'

describe('plugins’ commands (9.9)', () => {
  it('reads a command file’s description, what to type after it, and its prompt', () => {
    const command = parseCommandFile(
      'review',
      '---\ndescription: Review a file\nargument-hint: "[file] [focus]"\n---\nReview $1, focusing on $2.\n',
    )
    expect(command).toEqual({
      name: 'review',
      description: 'Review a file',
      argumentHint: '[file] [focus]',
      body: 'Review $1, focusing on $2.',
    })
    // Without front matter, its first line describes it.
    expect(parseCommandFile('tidy', '# Tidy the imports\n\nSort them.').description).toBe('Tidy the imports')
  })

  it('fills in what you typed, as Claude Code does', () => {
    const review = parseCommandFile('review', 'Review $1, focusing on $2.')
    expect(fillCommand(review, 'app.ts errors')).toBe('Review app.ts, focusing on errors.')
    const all = parseCommandFile('explain', 'Explain this: $ARGUMENTS')
    expect(fillCommand(all, 'how caching works')).toBe('Explain this: how caching works')
    // A command that takes nothing gets what you typed after it.
    const plain = parseCommandFile('tidy', 'Tidy the imports.')
    expect(fillCommand(plain, 'in app.ts')).toBe('Tidy the imports.\n\nin app.ts')
    expect(typedCommand('/review app.ts errors')).toEqual({ name: 'review', rest: 'app.ts errors' })
    expect(typedCommand('/git:commit')).toEqual({ name: 'git:commit', rest: '' })
    expect(typedCommand('not a command')).toBeNull()
  })

  it('names a command after its plugin only when two plugins share the name', () => {
    const command = (name: string) => ({ name, description: '', body: '' })
    const commands = pluginCommands([
      { name: 'git', enabled: true, commands: [command('commit'), command('review')] },
      { name: 'code', enabled: true, commands: [command('review')] },
      { name: 'off', enabled: false, commands: [command('hidden')] },
    ])
    expect(commands.map((c) => c.slash)).toEqual(['commit', 'git:review', 'code:review'])
  })
})
