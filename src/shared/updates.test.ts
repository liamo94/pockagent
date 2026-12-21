import { describe, expect, it } from 'vitest'
import { compareVersions, justUpdated, notesSince, restartWaitsFor } from './updates'

describe('restartWaitsFor', () => {
  it('names what a restart would stop', () => {
    expect(restartWaitsFor({ replies: 0, tasks: 0, recordings: 0 })).toBeNull()
    expect(restartWaitsFor({ replies: 1, tasks: 0, recordings: 0 })).toBe('the reply')
    expect(restartWaitsFor({ replies: 2, tasks: 1, recordings: 0 })).toBe('2 replies and a background task')
    expect(restartWaitsFor({ replies: 1, tasks: 3, recordings: 1 })).toBe(
      'the reply, 3 background tasks and the recording',
    )
  })
})

describe('notesSince', () => {
  const changelog = `# Changelog

## Unreleased

- Coming.

## 0.9.2 (22 December 2026)

## 0.9.1 (21 December 2026)

- One more line.

## 0.9.1-beta.1 (20 December 2026)

- Most of it.
- And this.

## 0.9.0 (19 December 2026)

The first one.
`
  it('takes every version’s notes since the last one, newest first', () => {
    expect(notesSince(changelog, '0.9.0', '0.9.1')).toEqual([
      { version: '0.9.1', notes: '- One more line.' },
      { version: '0.9.1-beta.1', notes: '- Most of it.\n- And this.' },
    ])
    expect(notesSince(changelog, '0.9.1-beta.1', '0.9.1')).toEqual([{ version: '0.9.1', notes: '- One more line.' }])
  })

  it('leaves out Unreleased and versions without notes', () => {
    expect(notesSince(changelog, '0.9.1', '0.9.2')).toEqual([])
    expect(notesSince(changelog, '0.8.0', '0.9.0')).toEqual([{ version: '0.9.0', notes: 'The first one.' }])
  })
})

describe('versions', () => {
  it('orders betas before their release', () => {
    expect(compareVersions('0.9.1', '0.9.0')).toBeGreaterThan(0)
    expect(compareVersions('0.9.1-beta.2', '0.9.1-beta.10')).toBeLessThan(0)
    expect(compareVersions('0.9.1-beta.2', '0.9.1')).toBeLessThan(0)
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0)
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
  })

  it('knows a launch on a newer version', () => {
    expect(justUpdated(null, '0.9.0')).toBe(false)
    expect(justUpdated('0.9.0', '0.9.0')).toBe(false)
    expect(justUpdated('0.9.0', '0.9.1-beta.1')).toBe(true)
    expect(justUpdated('0.9.1', '0.9.0')).toBe(false)
  })
})
