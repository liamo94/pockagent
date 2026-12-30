import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { branchNameProblem } from '@shared/git'
import type { Chat, ChatWorktree, WorktreeAsk, WorktreeSwitchFrom } from '@shared/types'
import { repoRootOf } from '../ai/harness/trust'
import type { KeptStash } from '@shared/git'
import { keptLines, type GhAnswer } from '@shared/settled'
import { chatUsing } from '@shared/worktrees'
import { markForeign, NO_HOOKS, runGit } from './run-git'
import { defaultRef, settled } from './settled'
import { keptOn, stashAndSwitch, switchTo } from './stash-switch'
import { removeJudged } from './worktrees'

/**
 * A chat moving to another branch or pull request in words (15.11's `use_worktree`): always in its
 * own worktree, so your folder's branch never changes. A chat that has one switches it in place; a
 * chat working in the folder itself gets one. It lands on the branch by its own name when no other
 * checkout has it, so pockagent's git (Push, Update branch, the pull request chip) works as for any
 * branch; git then keeps that branch out of your folder until the chat lets it go. The default
 * branch, or one checked out somewhere else, gets a branch of the chat's own from its tip with no
 * upstream, and a fork's pull request one from `pull/N/head`: a push from there can't reach it.
 *
 * Planned when the model asks (so a branch or pull request that isn't there fails the call), and
 * applied as planned when the reply ends (chat-runner). What moved meanwhile makes git refuse
 * rather than guess: a branch made since, one moved since its fast-forward was planned, files in
 * the way. A fork's pull request always gets a fresh worktree, without the user's copied files.
 */

/** What the model asked for: a branch (or a new one, from the default branch), or a pull request. */
export type SwitchAsk = WorktreeAsk

/** Where a switch lands, and how it gets there. */
export interface SwitchPlan {
  /** The local branch it checks out. */
  branch: string
  /** Made by pockagent at `from` (a commit), when it isn't there yet; tracking `track` (`origin/x`). */
  make?: { from: string; track?: string }
  /** It was there before: pockagent never deletes it. */
  borrowed: boolean
  /** A fork's code: no setup command, nothing copied in, the folder's trust not lent (15.11). */
  foreign: boolean
  /** The pull request, when one was asked for. */
  pr?: { number: number; title: string; url: string; branch: string }
  /** A branch of the chat's own, and why: a push from it doesn't reach the branch asked for. */
  own?: { of: string; because: 'default' | 'elsewhere' | 'fork' | 'diverged'; where?: string }
  /**
   * A local branch behind its pull request's head, moved up to it first (`from` → `to`): only when
   * nothing has it checked out and it has nothing the pull request doesn't (15.11 review).
   */
  forward?: { from: string; to: string }
}

/** What planning needs besides git: GitHub's `gh`, asked in `cwd`. */
export interface SwitchDeps {
  gh?: (cwd: string, args: string[]) => Promise<GhAnswer<string>>
  /** Fetch first (asking); not when applying, which uses what asking fetched. */
  fetch: boolean
}

/** The worktree's remote: `origin`, else the first. Null with none. */
async function remoteOf(repo: string): Promise<string | null> {
  const remotes = (await runGit(repo, ['remote']).catch(() => '')).split('\n').filter(Boolean)
  return remotes.includes('origin') ? 'origin' : (remotes[0] ?? null)
}

/** The commit `ref` names, or null when there's no such ref (never a tag or a guess). */
const tipOf = (repo: string, ref: string): Promise<string | null> =>
  runGit(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).catch(() => null)

/** Where each local branch is checked out, by branch: `git worktree list`. */
async function checkouts(repo: string): Promise<Map<string, string>> {
  const out = await runGit(repo, ['worktree', 'list', '--porcelain'])
  const where = new Map<string, string>()
  let path = ''
  for (const line of out.split('\n')) {
    if (line.startsWith('worktree ')) path = line.slice('worktree '.length)
    else if (line.startsWith('branch refs/heads/')) where.set(line.slice('branch refs/heads/'.length), path)
  }
  return where
}

/** A branch name of the chat's own for `of`, not taken yet: `pockagent/ab12cd34-feature-x`. */
async function ownName(repo: string, chatId: string, of: string): Promise<string> {
  const slug =
    of
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^[-.]+|[-.]+$/g, '')
      .replace(/\.lock$/, '')
      .slice(0, 40) || 'branch'
  const stem = `pockagent/${chatId.slice(0, 8)}-${slug}`
  for (let n = 1; ; n++) {
    const name = n === 1 ? stem : `${stem}-${n}`
    if (!(await tipOf(repo, `refs/heads/${name}`))) return name
  }
}

/**
 * The remote's default branch as the remote says it now, as a fetched ref (end review of Phase
 * 15): `<remote>/HEAD` is missing in a repo that began with `git init` and `git remote add`, and
 * stale once the default branch is renamed. Null when the remote won't say or wasn't fetched.
 */
async function remoteDefault(repo: string, remote: string): Promise<string | null> {
  const said = await runGit(repo, ['ls-remote', '--symref', remote, 'HEAD'], 120_000).catch(() => '')
  const named = /^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(said)?.[1]
  if (!named) return null
  const ref = `refs/remotes/${remote}/${named}`
  return (await tipOf(repo, ref)) ? ref : null
}

/**
 * Where `ask` lands for the chat `chatId`, whose own worktree (if made) is `top`: checked, but
 * nothing changed. Rejects, saying why, for a branch or pull request that isn't there, one the chat
 * is on already, or a new name that's taken.
 */
export async function planSwitch(
  folder: string,
  chatId: string,
  ask: SwitchAsk,
  top: string | null,
  deps: SwitchDeps,
): Promise<SwitchPlan> {
  const repo = repoRootOf(folder)
  if (!repo) throw new Error('This chat’s project isn’t in a git repo.')
  const remote = await remoteOf(repo)
  if (deps.fetch && remote) await runGit(repo, ['fetch', '--quiet', remote], 120_000).catch(() => {})
  const base = (deps.fetch && remote && (await remoteDefault(repo, remote))) || (await defaultRef(repo))
  const baseName = base?.replace(/^refs\/(heads|remotes\/[^/]+)\//, '') ?? null
  const where = await checkouts(repo)
  // Checked out in another worktree or your folder: not this chat's own.
  const elsewhere = (branch: string): string | null => {
    const path = where.get(branch)
    return path && path !== top ? path : null
  }
  const own = async (of: string, from: string, because: NonNullable<SwitchPlan['own']>['because'], at?: string) => ({
    branch: await ownName(repo, chatId, of),
    make: { from },
    borrowed: false,
    own: { of, because, ...(at && { where: at }) },
  })

  if ('pr' in ask) {
    if (!deps.gh) throw new Error('GitHub’s gh isn’t installed, so pockagent can’t find the pull request.')
    const fields = 'number,title,url,state,headRefName,headRefOid,isCrossRepository'
    const answer = await deps.gh(repo, ['pr', 'view', String(ask.pr), '--json', fields])
    if (!answer.ok) throw new Error(`Couldn’t ask GitHub about #${ask.pr}: ${answer.message}`)
    const pr = JSON.parse(answer.value) as {
      number: number
      title: string
      url: string
      headRefName: string
      headRefOid: string
      isCrossRepository: boolean
    }
    const about = { number: pr.number, title: pr.title, url: pr.url, branch: pr.headRefName }
    if (pr.isCrossRepository) {
      // Someone else's repo: its head, fetched as GitHub keeps it here.
      if (!remote) throw new Error('This repo has no remote to fetch the pull request from.')
      if (deps.fetch) await runGit(repo, ['fetch', '--quiet', remote, `pull/${pr.number}/head`], 120_000)
      const from = (await tipOf(repo, pr.headRefOid)) ?? (deps.fetch ? await tipOf(repo, 'FETCH_HEAD') : null)
      if (!from) throw new Error(`Couldn’t fetch #${pr.number}’s commits.`)
      return { ...(await own(`pr-${pr.number}`, from, 'fork')), foreign: true, pr: about }
    }
    // Its head, which a branch of yours by that name may be behind (15.11 review).
    if (deps.fetch && remote && !(await tipOf(repo, pr.headRefOid)))
      await runGit(repo, ['fetch', '--quiet', remote, `pull/${pr.number}/head`], 120_000).catch(() => {})
    const head = await tipOf(repo, pr.headRefOid)
    const plan = await planBranch(pr.headRefName, head)
    return { ...plan, pr: about }
  }

  const name = ask.branch.trim().replace(/^refs\/heads\//, '')
  const problem = branchNameProblem(name)
  if (problem) throw new Error(problem)
  if (ask.create) {
    if ((await tipOf(repo, `refs/heads/${name}`)) || (remote && (await tipOf(repo, `refs/remotes/${remote}/${name}`))))
      throw new Error(`There’s a branch called ${name} already. Use it, or pick another name.`)
    const from = base ? await tipOf(repo, base) : await tipOf(repo, 'HEAD')
    if (!from) throw new Error('This repo has no commits to start a branch from.')
    return { branch: name, make: { from }, borrowed: false, foreign: false }
  }
  return planBranch(name)

  /**
   * A branch by name: its own when free; the chat's own from its tip when it's the default or taken.
   * For a pull request, `head` is its newest commit, which the chat starts from whatever the local
   * branch has: moved up to it when only behind, else a branch of the chat's own from it.
   */
  async function planBranch(name: string, head: string | null = null): Promise<SwitchPlan> {
    const local = await tipOf(repo!, `refs/heads/${name}`)
    const onRemote = remote ? await tipOf(repo!, `refs/remotes/${remote}/${name}`) : null
    if (!local && !onRemote && !head)
      throw new Error(`There’s no branch ${name} here${remote ? ` or on ${remote}` : ''}. Check its name.`)
    if (top && where.get(name) === top)
      throw new Error(
        head && local !== head
          ? `This chat is on ${name} already, behind the pull request: pull it (git pull --ff-only) instead.`
          : `This chat is on ${name} already.`,
      )
    const newest = head ?? onRemote ?? local
    // The default branch is never the chat's to commit to: a branch of its own from its newest.
    if (name === baseName) return { ...(await own(name, newest!, 'default')), foreign: false }
    const at = elsewhere(name)
    if (at) return { ...(await own(name, head ?? (local ?? onRemote)!, 'elsewhere', at)), foreign: false }
    if (local && head && local !== head) {
      const behind = await runGit(repo!, ['merge-base', '--is-ancestor', local, head]).then(
        () => true,
        () => false,
      )
      if (!behind) return { ...(await own(name, head, 'diverged')), foreign: false }
      return { branch: name, borrowed: true, foreign: false, forward: { from: local, to: head } }
    }
    if (local) return { branch: name, borrowed: true, foreign: false }
    if (!onRemote && head) return { branch: name, make: { from: head }, borrowed: false, foreign: false }
    return {
      branch: name,
      make: { from: head ?? onRemote!, track: `${remote}/${name}` },
      borrowed: false,
      foreign: false,
    }
  }
}

/** What a plan says, for the model and the chip: "feature-x (#512)", or the branch of its own. */
export function planWords(plan: SwitchPlan): string {
  const pr = plan.pr ? ` (#${plan.pr.number})` : ''
  return plan.own ? `${plan.branch}, a branch of its own from ${plan.own.of}${pr}` : `${plan.branch}${pr}`
}

/** Notes for the model about a plan: why a push won't reach it, and a fork's code. */
export function planNotes(plan: SwitchPlan): string[] {
  const notes: string[] = []
  if (plan.own?.because === 'default')
    notes.push(
      `${plan.own.of} is the default branch, so the chat works on ${plan.branch}, a branch of its own from it: open a pull request from that to change ${plan.own.of}.`,
    )
  if (plan.own?.because === 'elsewhere')
    notes.push(
      `${plan.own.of} is checked out in ${plan.own.where ?? 'another worktree'}, and git checks a branch out in one place at a time, so the chat works on ${plan.branch}, a copy of it: a push from there doesn't update ${plan.own.of}${plan.pr ? ` or #${plan.pr.number}` : ''}.`,
    )
  if (plan.own?.because === 'diverged')
    notes.push(
      `The user’s ${plan.own.of} has commits that #${plan.pr?.number ?? '?'} doesn’t, so the chat works on ${plan.branch}, a branch of its own from the pull request’s newest commit: theirs is left as it is, and a push from there doesn’t update the pull request.`,
    )
  if (plan.forward)
    notes.push(
      `The user’s ${plan.branch} was behind the pull request, with nothing of its own, so pockagent moved it up to the pull request’s newest commit.`,
    )
  if (plan.own?.because === 'fork')
    notes.push(
      `#${plan.pr!.number} comes from someone else’s fork, so the chat works on ${plan.branch}, a copy of its commits: a push from there doesn't update the pull request. Its code isn't the user's: pockagent ran no setup command and copied no files into the worktree, and its project settings aren't trusted.`,
    )
  return notes
}

/** What applying a plan did. */
export interface Applied {
  tree: ChatWorktree
  /** Where it was, for Back. */
  from: WorktreeSwitchFrom
  /** Changes stashed to switch, from that branch. */
  stashed?: { from: string; files: number }
  /** A stash of ours made earlier on the branch it switched to, to offer back (15.10b). */
  kept?: KeptStash
}

/**
 * What removing a worktree needs, as Mark done's tidy has it (end-of-phase review of Phase 15):
 * every chat, so one linked into it keeps it, and the worktrees' lock, so it isn't made again or
 * removed twice meanwhile.
 */
export interface RemoveDeps {
  chats?: () => Promise<Pick<Chat, 'id' | 'folder' | 'worktree' | 'archivedAt' | 'deletedAt' | 'title'>[]>
  whileRemoving?: <T>(top: string, remove: () => Promise<T>) => Promise<T>
}

/** What applying needs: making a new worktree where the chat's goes, and getting it ready (15.1b). */
export interface ApplyDeps extends RemoveDeps {
  /** The folder the chat's worktrees go in (the data folder's `worktrees`). */
  dir: string
  /** Setup (15.1b), for a worktree made here; not for a fork's code. */
  prepare?: (tree: ChatWorktree) => Promise<ChatWorktree>
}

/**
 * Removes the chat `chatId`'s worktree `tree` for a switch or Back, only when nothing would go with
 * it, as 15.2 judges: changes not committed, a rebase stopped part-way, ignored files changed (a
 * `.env`, a local database), submodules. Its commits stay on its branch and stashes are the repo's,
 * so those don't keep it, nor a fork's own ignored files. Refused while another chat works in it,
 * and not with `--force`: git refuses too if something changed since it was judged. `why` starts
 * the refusal.
 */
async function removeForSwitch(chatId: string, tree: ChatWorktree, why: string, deps: RemoveDeps): Promise<void> {
  const other = deps.chats ? chatUsing(tree.top, await deps.chats(), chatId) : null
  if (other) throw new Error(`${why}, and “${other.title}” works in this chat’s worktree, so it stays.`)
  const remove = async (): Promise<void> => {
    const answer = await settled(tree)
    // A fork's worktree's ignored files are what its code made (an install, a `.envrc`): not the
    // user's to keep, and leaving them behind is what a fresh worktree is for.
    const lost = answer.kept.filter(
      (k) => k.kind !== 'commits' && k.kind !== 'stash' && !(tree.foreign && k.kind === 'ignored'),
    )
    const unknown = lost.find((k) => k.kind === 'unknown')
    if (unknown)
      throw new Error(
        `${why}, and pockagent couldn’t tell what removing this chat’s worktree would lose (${unknown.why}).`,
      )
    if (lost.length)
      throw new Error(
        `${why}, and removing this chat’s worktree would lose ${keptLines({ kept: lost })}. Commit or move them first.`,
      )
    await removeJudged(tree, { ...answer, branchDeletable: false })
  }
  await (deps.whileRemoving ? deps.whileRemoving(tree.top, remove) : remove())
}

/**
 * Whether `branch` can go: made here at `from`, no commits since, and `from` on its upstream if it
 * has one (a pull request's branch it was made to track): it holds nothing that isn't elsewhere.
 * One with a stash of ours made on it stays, as that stash is offered back there (end review).
 */
async function untouched(repo: string, branch: string, from: string | undefined): Promise<boolean> {
  if (!from) return false
  const tip = await tipOf(repo, `refs/heads/${branch}`)
  if (tip !== from) return false
  if (await keptOn(repo, branch)) return false
  const upstream = await runGit(repo, ['rev-parse', '--abbrev-ref', `${branch}@{upstream}`]).catch(() => null)
  if (!upstream) return true
  // Tracking: made from it (a pull request's branch), so it holds nothing the remote doesn't.
  return runGit(repo, ['merge-base', '--is-ancestor', from, `${branch}@{upstream}`]).then(
    () => true,
    () => false,
  )
}

/** Makes `plan.branch` if it's to be made, or moves it up to its pull request's head, in `repo`. */
async function makeBranch(repo: string, plan: SwitchPlan): Promise<void> {
  // Only from where it was when planned: a branch that moved since isn't moved again.
  if (plan.forward) await runGit(repo, ['update-ref', `refs/heads/${plan.branch}`, plan.forward.to, plan.forward.from])
  if (!plan.make) return
  await runGit(repo, ['branch', '--no-track', plan.branch, plan.make.from])
  if (plan.make.track) await runGit(repo, ['branch', `--set-upstream-to=${plan.make.track}`, plan.branch])
}

/** The chat's worktree as made for `plan`: what it was carries over but the old branch's state. */
function treeFor(
  plan: SwitchPlan,
  place: Pick<ChatWorktree, 'path' | 'top' | 'repo'> & Partial<ChatWorktree>,
): ChatWorktree {
  // The pull request, checks notice, kept reasons and removal were the old branch's.
  const rest: Partial<ChatWorktree> = { ...place }
  for (const key of ['pr', 'kept', 'removedAt', 'branchDeleted', 'branchKept'] as const) delete rest[key]
  return {
    ...(rest as Pick<ChatWorktree, 'path' | 'top' | 'repo'>),
    branch: plan.branch,
    ...(plan.make ? { from: plan.make.from } : { from: undefined }),
    borrowed: plan.borrowed || undefined,
    foreign: plan.foreign || undefined,
  }
}

/**
 * Applies `plan` to `chat`: its own worktree switched in place, or one made for it. Changes not
 * committed there refuse, unless `stash` (15.10b's named stash, offered back on the way back).
 * The branch the chat leaves goes when pockagent made it and nothing happened on it (its tip where
 * it was made and on its upstream if any, no pull request); otherwise it stays.
 */
export async function applySwitch(
  chat: Pick<Chat, 'id' | 'folder' | 'worktree'>,
  plan: SwitchPlan,
  stash: boolean,
  deps: ApplyDeps,
): Promise<Applied> {
  const had = chat.worktree && chat.worktree !== 'new' ? chat.worktree : null
  const there = !!had && !had.removedAt && existsSync(had.top)
  // A fork's code gets a fresh worktree, never one with the user's copied files and setup in it
  // (15.11 review), and leaving it takes a fresh one too, so nothing it left (a `.envrc`, an
  // install's files) is in the trusted one (end-of-phase review): the chat's goes first, judged as
  // Mark done's tidy judges it, its branch kept unless nothing happened on it.
  if (had && there && (plan.foreign || had.foreign)) {
    const why = plan.foreign
      ? 'A fork’s pull request gets a fresh worktree'
      : 'Leaving a fork’s code takes a fresh worktree'
    const branch = await runGit(had.top, ['branch', '--show-current']).catch(() => '')
    await removeForSwitch(chat.id, had, why, deps)
    if (branch === had.branch && !had.borrowed && !had.pr && (await untouched(had.repo, branch, had.from)))
      await runGit(had.repo, ['branch', '-D', branch]).catch(() => {})
  } else if (had && there) {
    const branch = await runGit(had.top, ['branch', '--show-current']).catch(() => '')
    const tip = await tipOf(had.top, 'HEAD')
    await makeBranch(had.repo, plan)
    const to = { name: plan.branch, remote: false }
    const switched = await (stash ? stashAndSwitch(had.top, to) : switchTo(had.top, to)).catch((error: Error) => error)
    if (switched instanceof Error || switched.state === 'in-the-way') {
      if (plan.make) await runGit(had.repo, ['branch', '-D', plan.branch]).catch(() => {})
      if (switched instanceof Error) throw switched
      throw new Error(
        `It has changes not committed that switching would lose (${switched.files.slice(0, 3).join(', ')}${switched.files.length > 3 ? '…' : ''}). Commit them, or ask the user whether to stash them.`,
      )
    }
    // The chat's own branch, made by pockagent and never used: nothing to keep. Not one changes were
    // stashed from, which are offered back on it.
    let deleted = false
    const stashed = switched.stashed
    if (
      branch &&
      branch === had.branch &&
      !had.borrowed &&
      !had.pr &&
      !stashed &&
      (await untouched(had.repo, branch, had.from))
    )
      deleted = await runGit(had.repo, ['branch', '-D', branch]).then(
        () => true,
        () => false,
      )
    return {
      tree: treeFor(plan, had),
      from: { kind: 'branch', branch: branch || null, tip, tree: had, ...(deleted && { deleted }) },
      ...(stashed && { stashed }),
      ...(switched.kept && { kept: switched.kept }),
    }
  }
  // Working in the folder itself (or its worktree still to make): one made now, on that branch.
  const folder = chat.folder
  if (!folder) throw new Error('This chat has no project.')
  const repo = repoRootOf(folder)
  if (!repo) throw new Error('This chat’s project isn’t in a git repo.')
  const top = had?.top ?? join(deps.dir, `${basename(repo)}-${chat.id.slice(0, 8)}`)
  await runGit(repo, ['worktree', 'prune']).catch(() => {})
  await makeBranch(repo, plan)
  try {
    // A fork's code is checked out with none of the repo's hooks, and marked so none run later
    // (end-of-phase review of Phase 15).
    await runGit(repo, [...(plan.foreign ? NO_HOOKS : []), 'worktree', 'add', top, plan.branch])
    if (plan.foreign) await markForeign(top)
  } catch (error) {
    if (plan.make) await runGit(repo, ['branch', '-D', plan.branch]).catch(() => {})
    throw error
  }
  const made = treeFor(plan, { path: join(top, folder.slice(repo.length)), top, repo })
  // A fork's code gets no setup: its own install scripts would run with the user's rights.
  const ready = plan.foreign || !deps.prepare ? made : await deps.prepare(made).catch(() => made)
  return { tree: ready, from: { kind: 'folder', worktree: chat.worktree ?? null } }
}

/**
 * Puts the chat back where `from` says it was (the chip's Back): its worktree on the branch it
 * left (made again at its old tip, when it went), or, from the folder itself, the worktree made for
 * the switch removed. Refuses with changes not committed, rather than lose them, and keeps a branch
 * pockagent didn't make or that has commits.
 */
export async function switchBack(
  chatId: string,
  tree: ChatWorktree,
  from: WorktreeSwitchFrom,
  deps: RemoveDeps = {},
): Promise<{ worktree: Chat['worktree']; kept?: KeptStash }> {
  const changed = existsSync(tree.top)
    ? await runGit(tree.top, ['status', '--porcelain', '--untracked-files=normal'])
    : ''
  if (changed) throw new Error('Its worktree has changes not committed. Commit or stash them first.')
  if (from.kind === 'folder') {
    const branch = existsSync(tree.top) ? await runGit(tree.top, ['branch', '--show-current']).catch(() => '') : ''
    // Judged as Mark done's tidy judges it (end-of-phase review): an ignored `.env` changed there
    // or a rebase stopped part-way keeps it.
    if (existsSync(tree.top)) await removeForSwitch(chatId, tree, 'Going back removes the worktree made for it', deps)
    else await runGit(tree.repo, ['worktree', 'prune']).catch(() => {})
    if (branch === tree.branch && !tree.borrowed && !tree.pr && (await untouched(tree.repo, branch, tree.from)))
      await runGit(tree.repo, ['branch', '-D', branch]).catch(() => {})
    return { worktree: from.worktree }
  }
  if (!from.branch) throw new Error('It wasn’t on a branch before, so there’s none to go back to.')
  if (!(await tipOf(tree.repo, `refs/heads/${from.branch}`))) {
    if (!from.tip) throw new Error(`${from.branch} isn’t there any more.`)
    await runGit(tree.repo, ['branch', '--no-track', from.branch, from.tip])
  }
  const left = await runGit(tree.top, ['branch', '--show-current']).catch(() => '')
  const switched = await switchTo(tree.top, { name: from.branch, remote: false })
  if (switched.state === 'in-the-way') throw new Error('Files there would be lost switching back.')
  if (left === tree.branch && !tree.borrowed && !tree.pr && (await untouched(tree.repo, left, tree.from)))
    await runGit(tree.repo, ['branch', '-D', left]).catch(() => {})
  // As it was then (its pull request, borrowed, foreign and all), but where it is now: the folder's
  // setup and port stay the worktree's. Nothing of the branch it left carries over (15.11 review).
  const place: Partial<ChatWorktree> = { path: tree.path, top: tree.top, repo: tree.repo }
  for (const key of ['port', 'setup', 'readyAt'] as const)
    if (tree[key] !== undefined) Object.assign(place, { [key]: tree[key] })
  const worktree: ChatWorktree = { ...from.tree, ...place }
  for (const key of ['port', 'setup', 'readyAt'] as const) if (tree[key] === undefined) delete worktree[key]
  return { worktree, ...(switched.kept && { kept: switched.kept }) }
}

/**
 * A worktree for a chat that doesn't exist yet, `chatId`, on `ask` (start_chat's `branch` or `pr`,
 * 15.11): planned and made as use_worktree's from the folder itself.
 */
export async function startOn(
  folder: string,
  chatId: string,
  ask: SwitchAsk,
  deps: Omit<SwitchDeps, 'fetch'> & ApplyDeps,
): Promise<ChatWorktree> {
  const plan = await planSwitch(folder, chatId, ask, null, { gh: deps.gh, fetch: true })
  return (await applySwitch({ id: chatId, folder, worktree: null }, plan, false, deps)).tree
}
