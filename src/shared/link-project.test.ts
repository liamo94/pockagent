import { describe, expect, it } from 'vitest'
import { matchProject, noteAsks, takeLinkMarker, withoutLinkMarker } from './link-project'

describe('the link-project marker', () => {
  it('comes off the last line, with the name it carried', () => {
    expect(withoutLinkMarker('Can’t see it.\n\n[[link-project: pockagent]]\n')).toEqual({
      text: 'Can’t see it.',
      name: 'pockagent',
    })
    expect(withoutLinkMarker('[[link-project:~/dev/my app ]]').name).toBe('~/dev/my app')
  })

  it('is only a marker on its own last line, outside a code block', () => {
    const quoted = 'It looks like `[[link-project: x]]` in the prompt.'
    expect(withoutLinkMarker(quoted)).toEqual({ text: quoted, name: null })
    const block = 'The prompt asks for:\n\n```\n[[link-project: NAME]]'
    expect(withoutLinkMarker(block)).toEqual({ text: block, name: null })
    const tilde = 'Fences:\n\n~~~\n```\n[[link-project: NAME]]'
    expect(withoutLinkMarker(tilde)).toEqual({ text: tilde, name: null })
    expect(withoutLinkMarker('```js\nx()\n```\n\n[[link-project: app]]').name).toBe('app')
    expect(withoutLinkMarker('Ok.\r\n\r\n[[link-project: app]]\r\n')).toEqual({ text: 'Ok.', name: 'app' })
    const after = '[[link-project: a]]\n\nMore text.'
    expect(withoutLinkMarker(after)).toEqual({ text: after, name: null })
  })

  it('holds back a last line partway into one as it streams, and shows it once it’s something else', () => {
    expect(withoutLinkMarker('Ok.\n\n[[li').text).toBe('Ok.')
    expect(withoutLinkMarker('Ok.\n\n[[link-project: pock').text).toBe('Ok.')
    expect(withoutLinkMarker('Ok.\n\n[[link-project: pockagent]').text).toBe('Ok.')
    expect(withoutLinkMarker('Ok.\n\n[[').text).toBe('Ok.\n\n[[')
    expect(withoutLinkMarker('Ok.\n\n[[lists]]').text).toBe('Ok.\n\n[[lists]]')
  })

  it('comes off a finished reply’s last text part only', () => {
    const parts = [
      { type: 'text' as const, text: 'First.' },
      { type: 'reasoning' as const, text: 'hm' },
      { type: 'text' as const, text: 'Then.\n[[link-project: app]]' },
    ]
    expect(takeLinkMarker(parts)).toEqual({ parts: [parts[0], parts[1], { type: 'text', text: 'Then.' }], name: 'app' })
    expect(takeLinkMarker(parts.slice(0, 2))).toEqual({ parts: parts.slice(0, 2), name: null })
  })
})

describe('matching its name to a folder', () => {
  const home = '/Users/me'
  const known = {
    folders: [
      '/Users/me/dev/site',
      '/Users/me/Documents/dev/pockagent',
      '/Users/me/old/pockagent',
      '/Users/me/.t3/worktrees/app',
    ],
    projects: [{ name: 'Mangle app', folder: '/Users/me/dev/mangle' }],
  }

  it('finds a folder by its name, the most recent of two, ignoring case, spaces and dashes', () => {
    expect(matchProject('pockagent', known, home)).toBe('/Users/me/Documents/dev/pockagent')
    expect(matchProject('PockAgent', known, home)).toBe('/Users/me/Documents/dev/pockagent')
    expect(matchProject('"site"', known, home)).toBe('/Users/me/dev/site')
    expect(matchProject('pock-agent', known, home)).toBe('/Users/me/Documents/dev/pockagent')
  })

  it('finds a project by its own name or its folder’s', () => {
    expect(matchProject('mangle app', known, home)).toBe('/Users/me/dev/mangle')
    expect(matchProject('mangle', known, home)).toBe('/Users/me/dev/mangle')
  })

  it('takes a path only to a folder you’ve used, so a page can’t name any folder on your Mac', () => {
    expect(matchProject('~/old/pockagent/', known, home)).toBe('/Users/me/old/pockagent')
    expect(matchProject('/Users/me/dev/site', known, home)).toBe('/Users/me/dev/site')
    expect(matchProject('~/.ssh', known, home)).toBeNull()
    expect(matchProject('/etc', known, home)).toBeNull()
  })

  it('leaves out folders in hidden folders, and matches nothing for a name it doesn’t know', () => {
    expect(matchProject('app', known, home)).toBeNull()
    expect(matchProject('~/.t3/worktrees/app', known, home)).toBeNull()
    expect(matchProject('  ', known, home)).toBeNull()
  })
})

describe('whether the reply after linking asks first', () => {
  const reply = (asks?: boolean) => ({
    role: 'assistant' as const,
    parts: [
      { type: 'text' as const, text: 'Ok.' },
      ...(asks === undefined ? [] : [{ type: 'link-project' as const, name: 'app', asks }]),
    ],
  })
  const mine = { role: 'user' as const, parts: [{ type: 'text' as const, text: 'Fix it' }] }

  it('goes by the latest reply’s note, and asks when there’s none to go by', () => {
    expect(noteAsks([mine, reply(false)])).toBe(false)
    expect(noteAsks([mine, reply(true)])).toBe(true)
    expect(noteAsks([mine, reply(false), mine, reply()])).toBe(true)
    expect(noteAsks([])).toBe(true)
  })
})
