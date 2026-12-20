import { describe, expect, it } from 'vitest'
import { compareVersions, justUpdated, restartWaitsFor, versionNotes } from './updates'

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

describe('versionNotes', () => {
  const changelog = `# Changelog

## Unreleased

- Coming.

## 0.9.1 (21 December 2026)

- Fixed a thing.
- Added another.

## 0.9.0 (20 December 2026)

The first one.
`
  it('takes one version’s section', () => {
    expect(versionNotes(changelog, '0.9.1')).toBe('- Fixed a thing.\n- Added another.')
    expect(versionNotes(changelog, '0.9.0')).toBe('The first one.')
    expect(versionNotes(changelog, '0.9.2')).toBeNull()
    expect(versionNotes(changelog, '0.9')).toBeNull()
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
