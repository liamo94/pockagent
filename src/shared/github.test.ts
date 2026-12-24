import { describe, expect, it } from 'vitest'
import { githubLinks, githubRepo, type GitHubPlace } from './github'

describe('githubRepo', () => {
  it('reads a GitHub remote however it was written', () => {
    const repo = { name: 'liamo94/pockagent', url: 'https://github.com/liamo94/pockagent' }
    for (const remote of [
      'git@github.com:liamo94/pockagent.git',
      'git@github.com:liamo94/pockagent',
      'https://github.com/liamo94/pockagent.git',
      'https://github.com/liamo94/pockagent',
      'https://github.com/liamo94/pockagent/',
      'https://x-access-token:abc@github.com/liamo94/pockagent.git',
      'ssh://git@github.com/liamo94/pockagent.git',
      'ssh://git@github.com:22/liamo94/pockagent.git',
      ' git@github.com:liamo94/pockagent.git\n',
    ])
      expect(githubRepo(remote), remote).toEqual(repo)
  })

  it('keeps dots in a repo name', () => {
    expect(githubRepo('git@github.com:liamo94/liamo.co.git')?.name).toBe('liamo94/liamo.co')
  })

  it('leaves other hosts alone', () => {
    expect(githubRepo('git@gitlab.com:me/app.git')).toBeNull()
    expect(githubRepo('https://github.company.com/me/app.git')).toBeNull()
    expect(githubRepo('https://notgithub.com/me/app')).toBeNull()
    expect(githubRepo('')).toBeNull()
  })
})

const place: GitHubPlace = {
  url: 'https://github.com/me/app',
  name: 'me/app',
  branch: 'main',
  base: 'main',
  pushed: true,
  upstream: null,
  path: '',
}
const kinds = (links: { kind: string }[]) => links.map((l) => l.kind)

describe('githubLinks', () => {
  it('lists the repo, its pull requests, issues and Actions on the base branch', () => {
    expect(githubLinks(place).map((l) => [l.label, l.url])).toEqual([
      ['me/app', 'https://github.com/me/app'],
      ['Pull requests', 'https://github.com/me/app/pulls'],
      ['Issues', 'https://github.com/me/app/issues'],
      ['Actions', 'https://github.com/me/app/actions'],
    ])
  })

  it('offers a new pull request for a branch without one', () => {
    const links = githubLinks({ ...place, branch: 'liam/open in' })
    expect(links.find((l) => l.kind === 'branch')?.url).toBe('https://github.com/me/app/tree/liam/open%20in')
    expect(links.find((l) => l.kind === 'new-pull-request')?.url).toBe(
      'https://github.com/me/app/compare/main...liam/open%20in?expand=1',
    )
  })

  it('opens the branch’s pull request when it has one, saying when it’s merged', () => {
    const pr = {
      number: 452,
      title: 'Open in',
      url: 'https://github.com/me/app/pull/452',
      state: 'OPEN' as const,
      draft: false,
      base: 'main',
      head: 'open-in',
      fork: false,
      checks: null,
    }
    const links = githubLinks({ ...place, branch: 'open-in' }, pr)
    expect(links.find((l) => l.kind === 'pull-request')).toEqual({
      kind: 'pull-request',
      label: '#452 Open in',
      url: pr.url,
    })
    expect(kinds(links)).not.toContain('new-pull-request')
    const merged = githubLinks({ ...place, branch: 'open-in' }, { ...pr, state: 'MERGED' })
    expect(merged.find((l) => l.kind === 'pull-request')?.label).toBe('#452 Open in (merged)')
    expect(kinds(merged)).not.toContain('new-pull-request')
  })

  it('leaves out a branch that isn’t pushed, and links the folder on the base', () => {
    const links = githubLinks({ ...place, branch: 'new-idea', pushed: false, path: 'apps/web' })
    expect(kinds(links)).toEqual(['repo', 'folder', 'pulls', 'issues', 'actions'])
    expect(links[1]?.url).toBe('https://github.com/me/app/tree/main/apps/web')
  })

  it('has no branch rows when the base isn’t known', () => {
    expect(kinds(githubLinks({ ...place, branch: 'master', base: null }))).toEqual([
      'repo',
      'pulls',
      'issues',
      'actions',
    ])
  })

  it('opens a fork’s pull request on the repo it came from', () => {
    const fork = { ...place, branch: 'fix', upstream: { name: 'org/app', url: 'https://github.com/org/app' } }
    const pr = githubLinks(fork).find((l) => l.kind === 'new-pull-request')
    expect(pr).toEqual({
      kind: 'new-pull-request',
      label: 'New pull request for fix into org/app',
      url: 'https://github.com/org/app/compare/main...me:fix?expand=1',
    })
  })

  it('links the folder inside the repo', () => {
    expect(githubLinks({ ...place, path: 'apps/web' })[1]).toEqual({
      kind: 'folder',
      label: 'web on main',
      url: 'https://github.com/me/app/tree/main/apps/web',
    })
  })
})
