import { randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, isAbsolute } from 'node:path'
import { folderFileStamp, folderTree, readFolderFile, walkFolder } from '@core/ai/context/folder'
import { readCode } from '@core/folders/linked-code'
import { describeChanges, reviewPrompt } from '@core/ai/review'
import { branchDiff, cut, reviewTarget } from '@core/folders/review-diff'
import { failedCheckLog, fixItMessage, fixItRefusal } from '@core/folders/check-logs'
import { mentionSearch } from '@core/folders/mention-search'
import { branchStatus, fetchRemote, listBranches, newBranch } from '@core/folders/branches'
import { pull, rebaseOnUpstream, type OfferKept } from '@core/folders/pull'
import { bringBack, stashAndSwitch, switchTo } from '@core/folders/stash-switch'
import {
  branchDetails,
  commitsOnlyOn,
  deleteBranch,
  deleteRemoteBranch,
  worktreeCount,
  type BranchDeps,
} from '@core/folders/branch-list'
import {
  askGh,
  branchPullRequest,
  branchPullRequestAnswer,
  pullRequestAbout,
  parsed,
  pullRequestChecks,
  branchPullRequests,
  githubPlace,
  openPullRequestsOn,
  repoPullRequests,
  type RepoPullRequests,
} from '@core/folders/github'
import {
  cleanUpMerged,
  listWorktrees,
  pruneWorktrees,
  removeWorktreeAt,
  type ListDeps,
  type Removed,
} from '@core/folders/worktree-list'
import { updateHold } from '@core/folders/folder-holds'
import { undoUpdate, updateBranch } from '@core/folders/update-branch'
import { findFolder, folderPath, listFolders, recentFolders } from '@core/folders/working-folder'
import type { ApiGroups } from '@shared/api'
import { countedChecks, updateSaid, type UpdateDone } from '@shared/git'
import type { GhAnswer } from '@shared/settled'
import { mergeIn } from '@shared/merges'
import { chatUsing } from '@shared/worktrees'
import { audioType, MAX_AUDIO_BYTES, videoType } from '@shared/audio'
import { MAX_FOLDER_FILES, type FolderListing } from '@shared/folders'
import { matchProject } from '@shared/link-project'
import type { AppContext } from '../app-context'
import { MAX_PDF_BYTES } from '../attachments'
import { openInEditor } from '../editor'
import { openIn, openInApps } from '../open-in'
import { findCommand } from './handoff'
import { unlisted } from '@shared/hand-offs'

/** A line or column the UI sent, if it's one: a whole number from 1. */
const lineNumber = (n: unknown): number | null => (Number.isSafeInteger(n) && (n as number) > 0 ? (n as number) : null)

/** How many folder handles main keeps. */
const MAX_OPENED = 100

export const foldersApi = ({
  chatWindow,
  store,
  state,
  settings,
  worktrees,
  chats: chatService,
  folderHolds,
  conflictFixer,
  merges,
}: AppContext): ApiGroups['folders'] => {
  /** Where GitHub's `gh` is, once looked for: until found, each Open on GitHub… looks again. */
  let gh: Promise<string | null> | null = null
  const ghPath = async (): Promise<string | null> => {
    gh ??= findCommand('gh')
    const found = await gh
    if (!found) gh = null
    return found
  }
  /**
   * What listing a repo's worktrees needs (15.4): whose chat each is, which a chat still needs, and
   * GitHub, from the repo's list shared with Branches… (one call, not one a branch: 21 of them took
   * about 4 s on pockagent's own repo), asking about a branch on its own only when that list was cut
   * short and doesn't have it.
   */
  const listDeps = async (): Promise<ListDeps> => {
    const chats = await store.listChats()
    const owners = new Map<string, (typeof chats)[number]>()
    for (const chat of chats)
      if (chat.worktree && chat.worktree !== 'new' && !chat.worktree.removedAt) owners.set(chat.worktree.top, chat)
    const replying = new Set(chatService.inUse().filter((id) => chatService.isRunning(id)))
    return {
      ownDir: worktrees.dir,
      home: homedir(),
      chatOf: (top) => owners.get(top)?.id ?? null,
      chatTree: (top) => {
        const tree = owners.get(top)?.worktree
        return tree && tree !== 'new' ? tree : null
      },
      usedBy: (top) => {
        const owner = owners.get(top)
        if (owner && replying.has(owner.id)) return `“${owner.title}” is replying in it`
        // Removing it would end the merge (end-of-phase review of Phase 15).
        const merging = mergeIn(top, merges.list())
        if (merging) return `pockagent is waiting to merge #${merging.pr} from it`
        const other = chatUsing(top, chats, owner?.id)
        if (!other) return null
        return `“${other.title}” ${replying.has(other.id) ? 'is replying in it' : 'works in it'}`
      },
      whileRemoving: (top, remove) => worktrees.whileRemoving(top, remove),
      warm: (repo) => void pullRequestsOf(repo),
      pullRequests: async (repo, branch) => {
        const all = await pullRequestsOf(repo)
        if (all?.ok) {
          const mine = all.value.prs.filter((pr) => pr.branch === branch)
          if (mine.length || !all.value.cut) return { ok: true, value: mine }
        }
        const found = await ghPath()
        return found ? branchPullRequests(repo, found, branch) : null
      },
    }
  }
  /**
   * A repo's pull requests (15.4b), asked again after a minute: the folder chip's count and
   * Branches… ask together, and Delete asks again just after the list did.
   */
  const repoPrs = new Map<string, { at: number; answer: Promise<GhAnswer<RepoPullRequests> | null> }>()
  const pullRequestsOf = (repo: string): Promise<GhAnswer<RepoPullRequests> | null> => {
    const known = repoPrs.get(repo)
    if (known && Date.now() - known.at < 60_000) return known.answer
    const answer = ghPath().then((found) => (found ? repoPullRequests(repo, found) : null))
    repoPrs.set(repo, { at: Date.now(), answer })
    // A failed ask isn't kept: signed in since, it works.
    void answer.then(
      (a) => a?.ok || repoPrs.delete(repo),
      () => repoPrs.delete(repo),
    )
    return answer
  }
  const branchDeps = (): BranchDeps => ({
    ownDir: worktrees.dir,
    home: homedir(),
    pullRequests: pullRequestsOf,
    // Delete on GitHub asks afresh, about this branch alone: the repo's list is a minute old at most
    // and only its newest pull requests.
    openPullRequests: async (repo, branch) => {
      const found = await ghPath()
      return found ? openPullRequestsOn(repo, found, branch) : null
    },
    branchPullRequests: async (repo, branch) => {
      const found = await ghPath()
      return found ? branchPullRequests(repo, found, branch) : null
    },
  })
  /** A chat whose worktree was removed from the list makes it again on its next use (15.3). */
  const forgetRemoved = async (done: Removed): Promise<void> => {
    for (const chat of await store.listChats()) {
      const tree = chat.worktree
      if (!tree || tree === 'new' || tree.top !== done.path || tree.removedAt) continue
      await store.updateChat(chat.id, {
        worktree: {
          ...tree,
          kept: undefined,
          removedAt: Date.now(),
          ...(done.branchDeleted && { branchDeleted: true }),
        },
      })
    }
  }
  const recent = async (keep?: string | null): Promise<string[]> =>
    recentFolders(
      homedir(),
      await store.listChats(),
      undefined,
      state.forgottenFolders(),
      typeof keep === 'string' ? keep : null,
    )
  /**
   * Folders you picked, dropped or typed, by their handle: the only places `read` reads from. The
   * oldest are forgotten past MAX_OPENED; a chip that old says to attach its folder again.
   */
  const opened = new Map<string, string>()
  const mentions = mentionSearch({
    home: homedir(),
    recent: () => recent(),
    chats: async () => (await store.listChats()).filter((c) => !unlisted(c)),
  })

  /** Update branch (15.8): no reply starts in a chat working in `folder` while git changes it. */
  const holdDeps = (): Parameters<typeof updateHold>[0] => ({
    chats: () => store.listChats(),
    isRunning: (id) => chatService.replyingOrStarting(id),
    holds: folderHolds,
  })
  const holdFor = (folder: string, branch: string): (() => Promise<() => void>) =>
    updateHold(holdDeps(), folder, branch)
  /**
   * A switch, a stash or a bring-back (15.10b) while no reply runs in the folder, nor starts: an
   * agent finding its branch or files changed under it mid-reply would be lost.
   */
  const switching = async <T>(folder: string, doing: string, run: () => Promise<T>): Promise<T> => {
    if (typeof folder !== 'string' || !folder) throw new Error('There’s no folder to switch.')
    const from = (await branchStatus(folder))?.branch ?? 'the branch'
    const release = await updateHold(holdDeps(), folder, from, { doing, again: 'Try again' })()
    try {
      return await run()
    } finally {
      release()
    }
  }
  /** Updates done, for Undo, by their id: what to put back never comes from the window. */
  const updates = new Map<string, UpdateDone>()
  /** Pull's offers to rebase (15.10c), by their id: Rebase replays what one listed, nothing else. */
  const offers = new Map<string, OfferKept>()
  /** Keeps an update for Undo, the newest 20. */
  const keepUpdate = (done: UpdateDone): void => {
    updates.set(done.id, done)
    if (updates.size > 20) updates.delete(updates.keys().next().value!)
  }

  /** Lists a folder, under a new handle, or the one it has when listing it again (`relist`). */
  const list = async (root: string, id: string = randomUUID()): Promise<FolderListing> => {
    const { name, entries, truncated } = await walkFolder(root)
    opened.set(id, root)
    if (opened.size > MAX_OPENED) opened.delete(opened.keys().next().value!)
    return { id, name, entries, tree: folderTree(entries, { truncated }), truncated }
  }

  return {
    choose: async (from) => {
      // It opens in the chat's folder, where what you'd attach usually is (a missing one is ignored).
      const [path] = await chatWindow.openDialog({
        properties: ['openDirectory'],
        buttonLabel: 'Attach',
        ...(typeof from === 'string' && isAbsolute(from) && { defaultPath: from }),
      })
      return path ? list(path) : null
    },
    open: async (path, from = null) => {
      const full = folderPath(path, from, homedir())
      const info = await stat(full).catch(() => null)
      if (info?.isDirectory()) return { folder: await list(full) }
      if (!info?.isFile()) return null
      if (videoType(full)) return { video: { name: basename(full), path: full } }
      // The UI checks it as it would any file you attach; this only stops a huge one being read.
      if (info.size > (audioType(full) ? MAX_AUDIO_BYTES : MAX_PDF_BYTES))
        throw new Error(`${basename(full)} is too large to attach.`)
      const data = new Uint8Array(await readFile(full))
      return { file: { name: basename(full), data, path: full, at: info.mtimeMs, size: info.size } }
    },
    read: async (folderId, paths) => {
      const root = opened.get(folderId)
      if (!root) throw new Error('That folder isn’t open any more. Attach it again.')
      if (paths.length > MAX_FOLDER_FILES) throw new Error(`Tick up to ${MAX_FOLDER_FILES} files.`)
      return Promise.all(
        paths.map((path) =>
          readFolderFile(root, path, MAX_PDF_BYTES).then(
            (read) => ({ path, ...read }),
            (error: Error) => ({ path, error: error.message }),
          ),
        ),
      )
    },
    relist: async (folderId) => {
      const root = opened.get(folderId)
      const info = root ? await stat(root).catch(() => null) : null
      return root && info?.isDirectory() ? list(root, folderId) : null
    },
    check: (files) =>
      Promise.all(
        files.map(async ({ folderId, path }) => {
          if (folderId === undefined) {
            const info = await stat(path).catch(() => null)
            return info?.isFile() ? { at: info.mtimeMs, size: info.size } : 'gone'
          }
          // A folder forgotten past MAX_OPENED can't be read again; what was read stays.
          const root = opened.get(folderId)
          return root ? ((await folderFileStamp(root, path)) ?? 'gone') : 'unknown'
        }),
      ),
    home: async () => homedir(),
    recent: (keep) => recent(keep),
    matchProject: async (name) =>
      matchProject(
        name,
        {
          folders: await recent(),
          projects: (await store.listProjects()).map((p) => ({ name: p.name, folder: p.folder })),
        },
        homedir(),
      ),
    forget: async (path, forget = true) => state.forgetFolder(path, forget),
    find: (typed, from) => findFolder(typed, from, homedir()),
    browse: async (typed, from) => {
      const path = await findFolder(typed, from, homedir())
      const folders = path && (await listFolders(path))
      return path && folders ? { path, folders } : null
    },
    mentions: (query, from, menu) => mentions(query, from, menu),
    code: (path, from) => readCode(path, from, homedir()),
    openInApps,
    openIn,
    github: (folder) => githubPlace(folder),
    pullRequest: async (folder) => {
      // Looked up once: it starts your login shell, which can take seconds.
      const found = await ghPath()
      return found ? branchPullRequest(folder, found) : null
    },
    pullRequestChecks: async (folder, pr) => {
      if (typeof folder !== 'string' || !Number.isInteger(pr) || pr < 1) return null
      const found = await ghPath()
      const answer = found ? await pullRequestChecks(folder, found, pr) : null
      return answer?.ok ? answer.value : null
    },
    fixItMessage: async (folder, pr) => {
      if (typeof folder !== 'string' || !Number.isInteger(pr) || pr < 1) throw new Error('No pull request to fix.')
      const found = await ghPath()
      if (!found) throw new Error('GitHub’s gh isn’t installed, so pockagent can’t read the checks.')
      const place = await githubPlace(folder)
      if (!place) throw new Error('This folder isn’t in a repo on GitHub.')
      const [checks, head] = await Promise.all([
        pullRequestChecks(folder, found, pr, place.name),
        askGh(found, folder, ['pr', 'view', String(pr), '-R', place.name, '--json', 'headRefName,url']),
      ])
      if (!checks.ok) throw new Error(`Couldn’t ask GitHub about #${pr}’s checks: ${checks.message}`)
      // Not knowing whose branch it is is a no: the fix would be pushed to whatever's checked out.
      if (!head.ok) throw new Error(`Couldn’t ask GitHub which branch #${pr} is from: ${head.message}`)
      const view = parsed<{ headRefName: string; url: string }>(head.value)
      if (!view?.headRefName) throw new Error(`Couldn’t tell which branch #${pr} is from.`)
      const refused = fixItRefusal(pr, view.headRefName, place.branch, place.base)
      if (refused) throw new Error(refused)
      // The ones that count (shared/git.ts), and that failed: a cancelled one has no log to read,
      // so it's sent only when nothing failed outright.
      const counted = countedChecks(checks.value)
      const failed = counted.filter((check) => check.bucket === 'fail')
      const broken = (failed.length ? failed : counted.filter((check) => check.bucket === 'cancel')).slice(0, 3)
      if (!broken.length) throw new Error(`#${pr}’s checks haven’t failed.`)
      const failures = await Promise.all(
        broken.map(async (check) => ({ check, lines: await failedCheckLog(folder, found, place.name, check) })),
      )
      return fixItMessage(pr, view.url, failures)
    },
    branch: (folder) => branchStatus(folder),
    branches: (folder) => listBranches(folder),
    worktrees: async (folder) => listWorktrees(folder, await listDeps()),
    review: async (folder, kind, typed, withDiff, base) => {
      // /init writes the instructions file, whatever's changed.
      if (kind === 'init') return { text: reviewPrompt(kind, typed) }
      const target = await reviewTarget(folder, base)
      if (!target)
        return {
          nothing:
            'Nothing to review: no changes that aren’t committed, and no commits on this branch its base doesn’t have.',
        }
      if (!withDiff) return { text: reviewPrompt(kind, typed, describeChanges(target)) }
      const diff =
        target.type === 'uncommitted'
          ? cut((await worktrees.changes(folder)) ?? '')
          : await branchDiff(folder, target.base)
      const name = target.type === 'uncommitted' ? 'changes.diff' : `${target.branch.replace(/\//g, '-')}.diff`
      return { text: reviewPrompt(kind, typed, describeChanges(target, name)), diff: { name, text: diff } }
    },
    removeWorktree: async (folder, path, force, shown) => {
      const done = await removeWorktreeAt(folder, path, await listDeps(), force, shown)
      await forgetRemoved(done)
      return { branchDeleted: done.branchDeleted }
    },
    cleanUpMerged: async (folder, paths) => {
      const { removed, skipped } = await cleanUpMerged(folder, paths, await listDeps())
      for (const done of removed) await forgetRemoved(done)
      return {
        removed: removed.length,
        branches: removed.filter((r) => r.branchDeleted).length,
        skipped: skipped.length,
      }
    },
    pruneWorktrees: (folder) => pruneWorktrees(folder),
    branchDetails: (folder) => branchDetails(folder, branchDeps()),
    branchDetail: async (folder, name) =>
      (await branchDetails(folder, branchDeps(), name))?.details.find((d) => d.name === name) ?? null,
    commitsOnlyOn: (folder, name) => commitsOnlyOn(folder, name),
    deleteBranch: (folder, name, tip, anyway) => deleteBranch(folder, name, tip, branchDeps(), anyway),
    deleteRemoteBranch: async (folder, name) => {
      const done = await deleteRemoteBranch(folder, name, branchDeps())
      repoPrs.clear()
      return done
    },
    worktreeCount: (folder) => worktreeCount(folder, branchDeps()),
    switchBranch: (folder, branch) => switching(folder, `switching to ${branch.name}`, () => switchTo(folder, branch)),
    stashAndSwitch: (folder, branch) =>
      switching(folder, `switching to ${branch.name}`, () => stashAndSwitch(folder, branch)),
    bringBack: (folder, sha) => switching(folder, 'bringing back stashed changes', () => bringBack(folder, sha)),
    newBranch: (folder, name) => newBranch(folder, name),
    fetch: (folder) => fetchRemote(folder),
    pull: async (folder) => {
      if (typeof folder !== 'string' || !folder) throw new Error('There’s no folder to pull into.')
      const branch = (await branchStatus(folder))?.branch ?? 'the branch'
      const hold = updateHold(holdDeps(), folder, branch, { doing: `pulling into ${branch}`, again: 'Pull' })
      const { result, kept } = await pull(folder, { hold })
      // Whose agent would fix a conflict, for the offer to say (Review 3).
      const chat = result.state === 'diverged' ? await conflictFixer.chatFor(folder).catch(() => null) : null
      if (result.state === 'diverged' && chat) result.offer.fixer = { chatId: chat.id, title: chat.title }
      if (kept) {
        offers.set(kept.offer.id, kept)
        if (offers.size > 20) offers.delete(offers.keys().next().value!)
      }
      return result
    },
    pullRebase: async (id) => {
      const kept = typeof id === 'string' ? offers.get(id) : undefined
      if (!kept) throw new Error('That pull can’t be rebased any more. Pull again.')
      offers.delete(id)
      const { folder, offer } = kept
      const hold = updateHold(holdDeps(), folder, offer.branch, {
        doing: `rebasing ${offer.branch}`,
        again: 'Pull again',
      })
      // Conflicts go to the chat whose own worktree this is (15.9), told nothing will be pushed.
      const result = await conflictFixer.updating(
        folder,
        { branch: offer.branch, said: updateSaid, pushes: false },
        (fix) => rebaseOnUpstream(kept, { hold, ...(fix && { fix }) }),
      )
      if (result.state === 'updated') keepUpdate(result.done)
      return result
    },
    abortRebase: async (folder) => typeof folder === 'string' && conflictFixer.abort(folder),
    updateBranch: async (folder) => {
      if (typeof folder !== 'string' || !folder) throw new Error('There’s no folder to update.')
      const status = await branchStatus(folder)
      if (!status?.branch) throw new Error('The folder isn’t on a branch, so there’s nothing to update.')
      // Its pull request's base; with no `gh` (a repo off GitHub), the default branch. A `gh` that
      // couldn't say stops it: a stack's branch put onto main would carry the ones below it.
      const found = await ghPath()
      let base: string | null = null
      let open: { number: number; url: string } | null = null
      let past: { sha: string; pr: number } | undefined
      if (found) {
        const answer = await branchPullRequestAnswer(folder, found)
        if (!answer.ok)
          throw new Error(`Couldn’t ask GitHub which branch ${status.branch} goes into: ${answer.message}`)
        const pr = answer.value?.pr
        if (pr?.state === 'OPEN') {
          if (pr.fork) throw new Error(`#${pr.number} comes from a fork, so pockagent doesn’t update it.`)
          base = pr.base
          open = pr
          // Built on one that merged by squash or rebase: restacked past its old commits (15.10a),
          // as a plain update would replay them again. Not knowing whether is a no, as above.
          const restack = answer.value?.restack
          if (restack && 'unknown' in restack)
            throw new Error(`Couldn’t ask GitHub what ${status.branch} was built on: ${restack.unknown}`)
          if (restack) past = { sha: restack.past, pr: restack.below }
        }
      }
      // Conflicts go to the chat whose own worktree this is (15.9), with what the branch meant.
      const described = found && open ? { gh: found, pr: open.number } : null
      const hold = holdFor(folder, status.branch)
      const result = await conflictFixer.updating(
        folder,
        {
          branch: status.branch,
          ...(described && { about: () => pullRequestAbout(folder, described.gh, described.pr) }),
          ...(open && { link: open.url }),
          said: updateSaid,
        },
        (fix) => updateBranch(folder, base, { hold, ...(fix && { fix }), ...(past && { past }) }),
      )
      if (result.state === 'updated') keepUpdate(result.done)
      return result
    },
    undoUpdate: async (id) => {
      const done = typeof id === 'string' ? updates.get(id) : undefined
      if (!done) throw new Error('That update can’t be put back any more.')
      const result = await undoUpdate(done, { hold: holdFor(done.folder, done.branch) })
      updates.delete(id)
      await conflictFixer.undone(done.id).catch(() => {})
      return result
    },
    openFile: async (path, from, how) => {
      const full = folderPath(path, from, homedir())
      if (how === 'editor') {
        const error = await openInEditor(full, settings.settings.editor)
        if (error) throw new Error(error)
        return
      }
      if (!(await stat(full).catch(() => null))?.isFile()) throw new Error(`${basename(full)} isn’t there any more.`)
      chatWindow.previewFile(full, basename(full))
    },
    openCode: async (path, from, line, column) => {
      if (typeof path !== 'string' || !path) throw new Error('That link doesn’t name a file.')
      if (from === null && !isAbsolute(path) && !path.startsWith('~/'))
        throw new Error(`Link a folder to this chat to open ${basename(path)}: the link starts there.`)
      const full = folderPath(path, from, homedir())
      // A model can link a file that was never there, so not "isn't there any more".
      if (!(await stat(full).catch(() => null)))
        throw new Error(
          `Couldn’t find ${path}${isAbsolute(path) || path.startsWith('~/') || !from ? '' : ` in ${basename(from)}`}.`,
        )
      const at = { line: lineNumber(line), column: lineNumber(column) }
      const error = await openInEditor(full, settings.settings.editor, at)
      if (error) throw new Error(error)
      // A folder shows in Finder, and the window stays so you can drag it in, as a file link did.
      if (!(await stat(full).catch(() => null))?.isDirectory()) chatWindow.hideForLink()
    },
    pick: async () => {
      const [path] = await chatWindow.openDialog({
        properties: ['openDirectory', 'createDirectory'],
        buttonLabel: 'Link',
      })
      return path ?? null
    },
  }
}
