/**
 * Open on GitHub… (Liam): the linked folder's repo on GitHub, from its git remote. Its branch, the
 * branch's pull request, and the repo's pull requests, issues and Actions.
 */

/** Where the linked folder sits in its repo, from git alone (core/folders/github.ts). */
export interface GitHubPlace {
  /** The repo's page, `https://github.com/owner/repo`. */
  url: string
  /** `owner/repo`. */
  name: string
  /** The branch checked out, or null when it isn't on one. */
  branch: string | null
  /** The branch work merges into: the remote's default, else `main`. */
  base: string
  /** The folder inside the repo, as `apps/web`, or '' at its top. */
  path: string
}

/** The branch's open pull request, from GitHub's `gh`. */
export interface PullRequestInfo {
  number: number
  title: string
  url: string
}

export type GitHubLinkKind =
  'repo' | 'folder' | 'branch' | 'pull-request' | 'new-pull-request' | 'pulls' | 'issues' | 'actions'

export interface GitHubLink {
  kind: GitHubLinkKind
  label: string
  url: string
}

/**
 * The GitHub repo a remote's address points at, or null for one elsewhere: `git@github.com:o/r.git`,
 * `https://github.com/o/r`, `ssh://git@github.com/o/r.git`, with or without a user or token.
 */
export function githubRepo(remote: string): { name: string; url: string } | null {
  const match =
    /^(?:(?:https?|ssh|git):\/\/(?:[^@/]+@)?github\.com(?::\d+)?\/|[^@\s]+@github\.com:)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(
      remote.trim(),
    )
  if (!match) return null
  const name = `${match[1]}/${match[2]}`
  return { name, url: `https://github.com/${name}` }
}

/** A branch or path in a link: each part encoded, the slashes kept, as GitHub's own links have them. */
const segments = (path: string): string => path.split('/').map(encodeURIComponent).join('/')

/** What ⌘K's Open on GitHub… lists, in order. `pr` is the branch's pull request, once `gh` has said. */
export function githubLinks(place: GitHubPlace, pr: PullRequestInfo | null = null): GitHubLink[] {
  const { url, branch, base, path } = place
  const onBranch = branch !== null && branch !== base
  const links: GitHubLink[] = [{ kind: 'repo', label: place.name, url }]
  if (path) {
    const name = path.split('/').at(-1)!
    links.push({
      kind: 'folder',
      label: `${name} on ${branch ?? base}`,
      url: `${url}/tree/${segments(branch ?? base)}/${segments(path)}`,
    })
  }
  if (onBranch) {
    links.push({ kind: 'branch', label: `Branch ${branch}`, url: `${url}/tree/${segments(branch)}` })
    links.push(
      pr
        ? { kind: 'pull-request', label: `#${pr.number} ${pr.title}`, url: pr.url }
        : {
            kind: 'new-pull-request',
            label: `New pull request for ${branch}`,
            url: `${url}/compare/${segments(base)}...${segments(branch)}?expand=1`,
          },
    )
  }
  links.push(
    { kind: 'pulls', label: 'Pull requests', url: `${url}/pulls` },
    { kind: 'issues', label: 'Issues', url: `${url}/issues` },
    { kind: 'actions', label: 'Actions', url: `${url}/actions` },
  )
  return links
}
