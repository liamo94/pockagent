import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { crashLine, reportUrl } from './report'

const params = (url: string): URLSearchParams => new URL(url).searchParams

describe('reportUrl', () => {
  it('opens the bug form with the version, macOS and the diagnostics filled in', () => {
    const url = reportUrl({ version: '0.9.0', macos: 'macOS 26.2.0', diagnostics: 'pockagent 0.9.0', crash: null })
    expect(url.startsWith('https://github.com/liamo94/pockagent/issues/new?')).toBe(true)
    expect(Object.fromEntries(params(url))).toEqual({
      template: 'bug.yml',
      version: '0.9.0',
      macos: 'macOS 26.2.0',
      diagnostics: 'pockagent 0.9.0',
    })
  })

  it('names a crash in the title and the diagnostics’ first line', () => {
    const at = new Date(2026, 11, 21, 14, 2).getTime()
    const app = params(reportUrl({ version: '0.9.0', macos: 'm', diagnostics: 'd', crash: { kind: 'app', at } }))
    expect(app.get('title')).toBe('pockagent quit unexpectedly')
    expect(app.get('diagnostics')).toBe('Crashed: pockagent quit unexpectedly, 21 December 2026 at 14:02\nd')
    const win = params(
      reportUrl({ version: '0.9.0', macos: 'm', diagnostics: 'd', crash: { kind: 'window', at, reason: 'oom' } }),
    )
    expect(win.get('title')).toBe('The window crashed')
    expect(win.get('diagnostics')?.split('\n')[0]).toBe(crashLine({ kind: 'window', at, reason: 'oom' }))
  })

  it('keeps the link short enough for GitHub', () => {
    const url = reportUrl({ version: '0.9.0', macos: 'm', diagnostics: 'x'.repeat(20_000), crash: null })
    expect(url.length).toBeLessThan(8000)
    expect(params(url).get('diagnostics')?.endsWith('…')).toBe(true)
  })

  it('puts the log’s last lines in a field of their own (14.5)', () => {
    const log = ['2026-12-23 14:02:11 info  Started pockagent 0.9.2', '2026-12-23 14:03:00 warn  A reply failed']
    const url = reportUrl({ version: '0.9.2', macos: 'm', diagnostics: 'd', crash: null, log })
    expect(params(url).get('log')).toBe(log.join('\n'))
    expect(params(reportUrl({ version: '0.9.2', macos: 'm', diagnostics: 'd', crash: null, log: [] })).has('log')).toBe(
      false,
    )
  })

  it('keeps the newest log lines that fit in the link', () => {
    const log = Array.from({ length: 40 }, (_, i) => `2026-12-23 14:02:11 warn  event ${i + 1}: ${'é /'.repeat(40)}`)
    const url = reportUrl({ version: '0.9.2', macos: 'm', diagnostics: 'x'.repeat(20_000), crash: null, log })
    expect(url.length).toBeLessThan(8000)
    const kept = params(url).get('log')!.split('\n')
    expect(kept.length).toBeGreaterThan(0)
    expect(kept.length).toBeLessThan(40)
    expect(kept.at(-1)).toContain('event 40')
  })

  it('fills in fields the bug form has, by their ids', () => {
    const form = readFileSync('.github/ISSUE_TEMPLATE/bug.yml', 'utf8')
    for (const id of ['version', 'macos', 'diagnostics', 'log']) expect(form).toContain(`id: ${id}\n`)
  })
})
