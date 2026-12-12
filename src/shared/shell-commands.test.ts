import { describe, expect, it } from 'vitest'
import { commandLine, commandName, commandOf, commandText } from './shell-commands'

const run = { output: 'M a.ts\nM b.ts', exitCode: 0, timedOut: false, truncated: false }

describe('commandLine', () => {
  it('takes the first line after ! as the command, leaving the rest', () => {
    expect(commandLine('!git diff')).toEqual({ command: 'git diff', rest: '' })
    expect(commandLine('! ls -la \nwhat changed?')).toEqual({ command: 'ls -la', rest: 'what changed?' })
  })

  it('finds none without ! first or with nothing after it', () => {
    expect(commandLine('say !hi')).toBeNull()
    expect(commandLine(' !ls')).toBeNull()
    expect(commandLine('!')).toBeNull()
    expect(commandLine('!  \nmore')).toBeNull()
  })
})

describe('commandName and commandOf', () => {
  it('names the output after the command, and reads it back', () => {
    expect(commandName('git diff')).toBe('$ git diff')
    expect(commandOf('$ git diff')).toBe('git diff')
    expect(commandOf('notes.txt')).toBeNull()
    expect(commandName('x'.repeat(100))).toHaveLength(82)
  })
})

describe('commandText', () => {
  it('writes what the model reads: the command, where and how it ended, and the output', () => {
    expect(commandText('git status', 'app', run)).toBe('$ git status\n(in app, exit code 0)\n\nM a.ts\nM b.ts')
    expect(commandText('sleep 60', 'app', { ...run, output: '', exitCode: null, timedOut: true })).toBe(
      '$ sleep 60\n(in app, stopped after 30 seconds)\n\n(no output)',
    )
    expect(commandText('seq 1 99999', '~', { ...run, truncated: true })).toContain('[Part of the output was left out')
  })
})
