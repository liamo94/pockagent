import type { GhAnswer } from '@shared/settled'

/**
 * A pull request as a model on your keys reads it (15.11's `read_pull_request`): GitHub's `gh` in
 * the chat's folder, for its description, its files and, unless left out, its diff. Claude Code
 * and Codex run `gh` themselves, and move to the pull request with `use_worktree`; a model on keys
 * can't run anything, and a worktree would change nothing for it, so it reads.
 */

/** The most of a pull request's text handed over: the description and diff past it are cut. */
export const MAX_PULL_REQUEST = 200_000

/** `gh` asked in `cwd`, with room for `maxBuffer` bytes of output: askGh in the app. */
export type AskGh = (cwd: string, args: string[], options?: { maxBuffer?: number }) => Promise<GhAnswer<string>>

/** Room for a big diff's output, which is then cut to MAX_PULL_REQUEST (Node's default is 1 MiB). */
const DIFF_BUFFER = 32 * 1024 * 1024

const FIELDS =
  'number,title,url,state,isDraft,author,baseRefName,headRefName,isCrossRepository,body,files,additions,deletions'

interface View {
  number: number
  title: string
  url: string
  state: 'OPEN' | 'CLOSED' | 'MERGED'
  isDraft: boolean
  author: { login: string } | null
  baseRefName: string
  headRefName: string
  isCrossRepository: boolean
  body: string
  files: { path: string; additions: number; deletions: number }[] | null
  additions: number
  deletions: number
}

/** A fence longer than any run of backticks in `text`, so a diff with ``` in it stays one block. */
const fenceFor = (text: string): string =>
  '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)))

/**
 * Pull request `number` of `folder`'s repo as Markdown: its title, state, branches, author,
 * description, files and diff (`diff` false leaves the diff out). Rejects, saying why, when `gh`
 * can't ask or there's no such pull request.
 */
export async function readPullRequest(folder: string, number: number, diff: boolean, gh: AskGh): Promise<string> {
  const [view, changes] = await Promise.all([
    gh(folder, ['pr', 'view', String(number), '--json', FIELDS]),
    diff ? gh(folder, ['pr', 'diff', String(number)], { maxBuffer: DIFF_BUFFER }) : null,
  ])
  if (!view.ok) throw new Error(`Couldn’t ask GitHub about #${number}: ${view.message}`)
  if (!view.value.trim()) throw new Error(`There’s no pull request #${number} in this project’s repo.`)
  const pr = JSON.parse(view.value) as View
  const state = pr.state === 'OPEN' ? (pr.isDraft ? 'open, a draft' : 'open') : pr.state.toLowerCase()
  const files = pr.files ?? []
  const lines = [
    `# #${pr.number} ${pr.title} (${state})`,
    pr.url,
    [
      pr.author && `By ${pr.author.login}`,
      `${pr.headRefName} → ${pr.baseRefName}`,
      pr.isCrossRepository && 'from a fork',
      `${files.length === 1 ? '1 file' : `${files.length} files`}, +${pr.additions} −${pr.deletions}`,
    ]
      .filter(Boolean)
      .join(' · '),
    '',
    '## Description',
    pr.body.trim() || '(None.)',
    '',
    '## Files',
    ...files.map((f) => `- ${f.path} (+${f.additions} −${f.deletions})`),
  ]
  let text = lines.join('\n')
  if (changes) {
    if (!changes.ok) text += `\n\n## Changes\nThe diff couldn’t be read: ${changes.message}`
    else {
      const room = Math.max(0, MAX_PULL_REQUEST - text.length)
      const cut = changes.value.length > room
      const shown = cut ? changes.value.slice(0, room) : changes.value
      const fence = fenceFor(shown)
      text += `\n\n## Changes\n${fence}diff\n${shown.replace(/\n?$/, '\n')}${fence}`
      if (cut)
        text += `\n[The diff goes on; this is its first ${room.toLocaleString('en')} characters. The user’s folder may be on another branch, so its files aren’t this pull request’s.]`
    }
  }
  return text.length > MAX_PULL_REQUEST + 1_000
    ? `${text.slice(0, MAX_PULL_REQUEST)}\n[It goes on; this is its first ${MAX_PULL_REQUEST.toLocaleString('en')} characters.]`
    : text
}
