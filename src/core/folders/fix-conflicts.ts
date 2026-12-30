import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  changedOutside,
  conflictedFiles,
  markersLeft,
  stoppedAt,
  worktreeState,
  type ConflictedFile,
  type StoppedAt,
} from './rebase-conflicts'
import { runGit } from './run-git'

/**
 * Conflicts, fixed by the agent (15.9). When Update branch's rebase stops on conflicts, the chat
 * whose worktree it is gets a message from pockagent naming them, and its reply edits only those
 * files (HarnessWork's `editsOnly`: no commands, nothing else). pockagent then checks what it did
 * and runs git itself: `git add`, `rebase --continue`, and on to the next commit that conflicts,
 * one round each, at most `MAX_ROUNDS`. Anything off stops it, and update-branch.ts puts the
 * branch back (`rebase --abort`), so a fix is all or nothing.
 *
 * What it checks after each reply (a separate agent tried to break the first design; each is
 * something it found):
 * - The rebase is where it left it: same commit being applied, same base, same tip, same HEAD.
 *   The agent can't run git, but a hook or a tool of its own might.
 * - It changed only the files in conflict: anything else it changed since the stop stops the fix,
 *   untracked files of yours left alone.
 * - No conflict markers are left (`git diff --check`), and a file deleted on one side has its
 *   answer in the reply: "Keep: path" or "Delete: path". Its edit tools can't delete a file, and
 *   leaving it there would keep it without anyone deciding.
 * - A file that isn't text, or a conflict git describes otherwise (a rename on both sides, say),
 *   stops at once: an agent can't edit its way out of those.
 */

/** Rounds before it gives up: one per commit that conflicts, so a long branch gets that many. */
export const MAX_ROUNDS = 10

/** A rebase of many commits on a big repo. */
const REBASE = 300_000

/** No hooks, no remembered resolutions (rerere), no editor: as update-branch.ts runs its rebase. */
export const QUIET_GIT = ['-c', 'core.hooksPath=/dev/null', '-c', 'rerere.enabled=false', '-c', 'core.editor=true']

/** One round: the commit it stopped at and its files in conflict. */
export interface ConflictRound {
  round: number
  at: StoppedAt
  files: ConflictedFile[]
}

/** How the agent's reply to a round ended, and what it said (where its keep-or-delete answers are). */
export interface RoundReply {
  status: 'complete' | 'stopped' | 'failed'
  text: string
  error?: string
  /** Why it ended, said as it is: past the time allowed, say. */
  why?: string
}

export type FixOutcome =
  { ok: true; rounds: number; files: string[] } | { ok: false; reason: string; rounds: number; files: string[] }

/**
 * Drives a rebase stopped on conflicts in `top` (the worktree's top folder) to its end, asking
 * `ask` to fix each round. Resolves once the rebase is done, or with why it stopped; the rebase is
 * left as it is then, for the caller to abort.
 */
export async function fixConflicts(
  top: string,
  { ask, maxRounds = MAX_ROUNDS }: { ask: (round: ConflictRound) => Promise<RoundReply>; maxRounds?: number },
): Promise<FixOutcome> {
  const fixed = new Set<string>()
  let rounds = 0
  const stop = (reason: string): FixOutcome => ({ ok: false, reason, rounds, files: [...fixed] })
  // What git said when it last stopped, for a stop that isn't a conflict.
  let said = ''
  for (;;) {
    const at = await stoppedAt(top)
    if (!at) return { ok: true, rounds, files: [...fixed] }
    const files = await conflictedFiles(top)
    if (!files.length)
      return stop(
        `The rebase stopped at “${at.subject}” for something other than a conflict${said ? `: ${said}` : '.'}`,
      )
    if (rounds >= maxRounds) return stop(`Still conflicting after ${maxRounds} rounds, at “${at.subject}”.`)
    const odd = files.find((f) => f.binary || f.link || f.kind === 'other')
    if (odd)
      return stop(
        odd.link
          ? `${odd.path} is a link, so the agent can’t merge it. Resolve it in a terminal.`
          : odd.binary
            ? `${odd.path} isn’t text, so the agent can’t merge it. Resolve it in a terminal.`
            : `${odd.path} conflicts in a way the agent can’t fix by editing (a rename on both sides, say). Resolve it in a terminal.`,
      )
    rounds++
    const before = await worktreeState(top)
    const reply = await ask({ round: rounds, at, files })
    if (reply.why) return stop(reply.why)
    if (reply.status === 'stopped') return stop('The reply was stopped.')
    if (reply.status === 'failed') return stop(`The reply failed${reply.error ? `: ${reply.error}` : '.'}`)

    const now = await stoppedAt(top)
    if (!now || now.step !== at.step || now.onto !== at.onto || now.origHead !== at.origHead || now.head !== at.head)
      return stop('The rebase moved while the agent worked, so pockagent stopped rather than guess.')
    const paths = files.map((f) => f.path)
    const outside = await changedOutside(top, paths, before)
    if (outside.length) return stop(`The agent changed ${listed(outside)} as well, which didn’t conflict.`)
    const left = await markersLeft(top, paths)
    if (left.length) return stop(`${listed(left)} still ${left.length === 1 ? 'has' : 'have'} conflict markers.`)

    const answers = decisionsIn(reply.text)
    const keep: string[] = []
    const remove: string[] = []
    for (const file of files) {
      const there = existsSync(join(top, file.path))
      if (file.kind === 'both-changed' || file.kind === 'both-added') {
        if (!there) return stop(`${file.path} is gone, though both sides kept it.`)
        keep.push(file.path)
        continue
      }
      const answer = answers.get(file.path)
      if (!answer) return stop(`The agent didn’t say whether to keep or delete ${file.path}.`)
      if (answer === 'keep' && !there) return stop(`The agent said to keep ${file.path}, but it isn’t there.`)
      ;(answer === 'keep' ? keep : remove).push(file.path)
    }
    if (keep.length) await runGit(top, ['add', '--', ...keep])
    if (remove.length) await runGit(top, ['rm', '--quiet', '--force', '--', ...remove])
    // A fix that took the base's side throughout leaves the commit with nothing of its own, which
    // git would drop: stopped rather than push the branch without it (15.9 review). Asked here, of
    // this commit, as a commit git drops for being on the base already (a squash-merged one) is
    // fine.
    const own = await runGit(top, ['diff', '--cached', '--quiet', 'HEAD']).then(
      () => false,
      () => true,
    )
    if (!own)
      return stop(
        `The fix left “${at.subject}” with no changes of its own, so git would drop it from the branch, and pockagent stopped.`,
      )
    for (const path of paths) fixed.add(path)
    try {
      await runGit(top, [...QUIET_GIT, 'rebase', '--continue'], REBASE)
      said = ''
    } catch (error) {
      // Stopped again (the next commit conflicts, or something else): the loop reads which.
      if (!(await stoppedAt(top))) throw error
      said = (error as Error).message
    }
  }
}

/** "a.ts", "a.ts and b.ts", "a.ts, b.ts and 2 more". */
function listed(paths: string[]): string {
  if (paths.length === 1) return paths[0]!
  if (paths.length <= 3) return `${paths.slice(0, -1).join(', ')} and ${paths.at(-1)}`
  return `${paths.slice(0, 2).join(', ')} and ${paths.length - 2} more`
}

/** The agent's "Keep: path" and "Delete: path" lines, by path; a later line wins. */
export function decisionsIn(text: string): Map<string, 'keep' | 'delete'> {
  const answers = new Map<string, 'keep' | 'delete'>()
  for (const [, word, path] of text.matchAll(/^[\s>*-]*\**(Keep|Delete)\**:\**\s*`?([^`\n]+?)`?\s*$/gim))
    answers.set(path!.trim(), word!.toLowerCase() as 'keep' | 'delete')
  return answers
}

/** What a file's conflict is, for the message. */
const KIND_TEXT: Record<ConflictedFile['kind'], string> = {
  'both-changed': 'changed on both sides',
  'both-added': 'added on both sides',
  'deleted-on-base': `deleted on the base, changed by this branch's commit`,
  'deleted-by-branch': `changed on the base, deleted by this branch's commit`,
  other: 'in conflict',
}

/**
 * pockagent's message for a round: which commit, which files, what to do and what not to. The
 * first round says what each side meant (`story`, sent with it as a page); later ones only what's
 * new, as the agent still has the rest.
 */
export function conflictMessage(
  { round, at, files }: ConflictRound,
  { branch, base, pushes = true }: { branch: string; base: string; pushes?: boolean },
): string {
  const lines = files.map((f) => `- \`${f.path}\`: ${KIND_TEXT[f.kind]}`)
  const deletes = files.some((f) => f.kind === 'deleted-on-base' || f.kind === 'deleted-by-branch')
  return [
    round === 1
      ? `pockagent is updating ${branch} onto the latest ${base} (a rebase), and it stopped on conflicts. ` +
        `It's applying ${branch}'s commit "${at.subject}" (${at.step} of ${at.steps}). The attached page says ` +
        `what changed on ${base} meanwhile.`
      : `The rebase went on and stopped again, at "${at.subject}" (${at.step} of ${at.steps}).`,
    `Files in conflict:\n${lines.join('\n')}`,
    'Resolve them by editing only these files, keeping what both sides meant: remove every conflict marker ' +
      '(<<<<<<<, =======, >>>>>>>). You can read any file, but you can only edit these, and you can’t run ' +
      `commands: pockagent stages them and continues the rebase${pushes ? ' and pushes' : ''} once you finish.`,
    deletes
      ? 'For a file deleted on one side, decide whether it stays: end your reply with a line "Keep: <path>" ' +
        'or "Delete: <path>" for each.'
      : '',
    `Nobody reads your reply until pockagent has finished${pushes ? ' and pushed' : ''}, so don’t ask ` +
      'anyone to do something first: where the two sides disagree, decide. Then say in a sentence or two ' +
      'how you resolved each file, and which side you kept where they disagreed.',
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** The base's commits since the branch left it, at most this many in the page. */
const STORY_COMMITS = 40
/** The page's size, about 8,000 tokens. */
const STORY_CHARS = 32_000

/**
 * What each side meant, for the first round's page: the pull request's description (`about`), the
 * base's commits since the branch left it, and which of them touched each file in conflict. All of
 * it written by others, so it goes as a page (outside text), not in pockagent's message.
 */
export async function conflictStory(
  top: string,
  { at, files, base, about }: { at: StoppedAt; files: ConflictedFile[]; base: string; about?: string },
): Promise<string> {
  const fork = await runGit(top, ['merge-base', at.onto, at.origHead]).catch(() => '')
  const range = fork ? `${fork}..${at.onto}` : at.onto
  const log = (more: string[]): Promise<string> =>
    runGit(top, ['log', '--no-merges', '--format=- %h %s', `--max-count=${STORY_COMMITS}`, range, ...more]).catch(
      () => '',
    )
  const parts = [
    about ? `## The pull request\n\n${about.trim()}` : '',
    `## ${base}'s commits since this branch left it`,
  ]
  parts.push((await log([])) || '(none)')
  for (const file of files) {
    const touched = await log(['--', file.path])
    if (touched) parts.push(`### Those that changed \`${file.path}\`\n\n${touched}`)
  }
  const story = parts.filter(Boolean).join('\n\n')
  return story.length > STORY_CHARS ? `${story.slice(0, STORY_CHARS)}\n\n(cut short)` : story
}
