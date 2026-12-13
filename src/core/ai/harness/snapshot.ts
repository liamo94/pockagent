import { execFile } from 'node:child_process'
import { copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { FileChange, TurnSnapshot, UndoPlan } from '@shared/types'

/**
 * What a harness changed in a turn, and Undo (9.16). Before Claude Code works in a folder,
 * pockagent takes a snapshot of its own, rather than trusting the harness to undo its edits:
 *
 * - **In a git repo**, the whole tree as a commit under `refs/pockagent/`, made with a copy of the
 *   index, so your working tree, index and branches don't move. Changes made by commands count too.
 * - **Outside git**, a copy of each file just before Claude Code's edit tools touch it. What its
 *   commands change isn't known, and the reply says so.
 *
 * After the turn, a second snapshot says what changed. Undo puts each file back as it was before
 * the turn, unless it changed again since in a way no later turn explains: then it's yours, and
 * left alone. See docs/concepts/harnesses.md.
 */

/** Runs git in `cwd`; resolves to its output. Injected in tests. */
type RunGit = (args: string[], cwd: string, env?: Record<string, string>) => Promise<Buffer>

const runGit: RunGit = (args, cwd, env) =>
  new Promise((done, fail) => {
    execFile(
      'git',
      args,
      { cwd, env: { ...process.env, ...env }, encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 },
      (error, stdout, stderr) => {
        // `git diff --no-index` says "different" with exit code 1.
        if (error && !(args.includes('--no-index') && error.code === 1)) {
          fail(new Error(stderr.toString().trim().split('\n').at(-1) || error.message))
        } else done(stdout)
      },
    )
  })

/** Who the snapshot commits say made them. */
const AUTHOR = {
  GIT_AUTHOR_NAME: 'pockagent',
  GIT_AUTHOR_EMAIL: 'pockagent@localhost',
  GIT_COMMITTER_NAME: 'pockagent',
  GIT_COMMITTER_EMAIL: 'pockagent@localhost',
}

/** A turn's snapshot and what it changed, for Undo. */
export interface Turn {
  id: string
  snapshot: TurnSnapshot
  files: FileChange[]
}

export class Snapshots {
  constructor(
    private readonly deps: {
      /** Where the copies outside git go: pockagent's own folder. */
      dir: string
      git?: RunGit
    },
  ) {}

  private git(args: string[], cwd: string, env?: Record<string, string>): Promise<string> {
    return (this.deps.git ?? runGit)(args, cwd, env).then((out) => out.toString())
  }

  /** Takes the before snapshot of `folder` for turn `id`. */
  async take(folder: string, id: string): Promise<TurnSnapshot> {
    const root = await this.git(['rev-parse', '--show-toplevel'], folder).then(
      (out) => out.trim(),
      () => null,
    )
    if (root) return { kind: 'git', root, before: await this.commit(root, `${id}-before`) }
    return { kind: 'copies', root: folder, dir: join(this.deps.dir, id) }
  }

  /** Outside git: keeps a copy of `path` before Claude Code first edits it this turn. */
  async beforeEdit(snapshot: TurnSnapshot, path: string): Promise<void> {
    if (snapshot.kind !== 'copies') return
    const rel = this.inside(snapshot, path)
    if (!rel) return
    const manifest = await this.manifest(snapshot)
    if (rel in manifest) return
    const existed = await stat(join(snapshot.root, rel)).then(
      (s) => s.isFile(),
      () => false,
    )
    if (existed) {
      await mkdir(dirname(join(snapshot.dir, 'before', rel)), { recursive: true })
      await copyFile(join(snapshot.root, rel), join(snapshot.dir, 'before', rel))
    }
    await this.saveManifest(snapshot, { ...manifest, [rel]: existed })
  }

  /** Takes the after snapshot, and says what the turn changed. */
  async finish(snapshot: TurnSnapshot, id: string): Promise<{ snapshot: TurnSnapshot; files: FileChange[] }> {
    if (snapshot.kind === 'git') {
      const after = await this.commit(snapshot.root, `${id}-after`)
      const done = { ...snapshot, after }
      return { snapshot: done, files: await this.gitChanges(snapshot.root, snapshot.before, after) }
    }
    // Outside git: the files it edited, as they are now, beside their copies.
    const manifest = await this.manifest(snapshot)
    const files: FileChange[] = []
    for (const rel of Object.keys(manifest)) {
      const now = await readFile(join(snapshot.root, rel)).catch(() => null)
      const before = manifest[rel] ? await readFile(join(snapshot.dir, 'before', rel)) : null
      if (now) {
        await mkdir(dirname(join(snapshot.dir, 'after', rel)), { recursive: true })
        await writeFile(join(snapshot.dir, 'after', rel), now)
      }
      if (now === null && before === null) continue
      if (now && before && now.equals(before)) continue
      const counts = await this.counts(
        before === null ? null : join(snapshot.dir, 'before', rel),
        now === null ? null : join(snapshot.dir, 'after', rel),
      )
      files.push({ path: rel, status: before === null ? 'added' : now === null ? 'deleted' : 'modified', ...counts })
    }
    return { snapshot, files }
  }

  /** One file's changes in a turn, as a unified diff. */
  async diff(snapshot: TurnSnapshot, path: string): Promise<string> {
    if (snapshot.kind === 'git') {
      if (!snapshot.after) return ''
      return this.git(['diff', '--no-color', snapshot.before, snapshot.after, '--', path], snapshot.root)
    }
    const manifest = await this.manifest(snapshot)
    const before = manifest[path] ? join(snapshot.dir, 'before', path) : '/dev/null'
    const after = await stat(join(snapshot.dir, 'after', path)).then(
      () => join(snapshot.dir, 'after', path),
      () => '/dev/null',
    )
    const out = await this.git(['diff', '--no-color', '--no-index', '--', before, after], snapshot.root)
    // Its headers name the copies; the file's own name reads better.
    return out.replaceAll(before, `a/${path}`).replaceAll(after, `b/${path}`)
  }

  /**
   * What undoing `turn` would do. A file it changed goes back to before it, as long as it's as the
   * last turn to change it left it (this one, or a later one, which goes too); one that isn't was
   * changed since by you, and stays.
   */
  async plan(turn: Turn, later: Turn[]): Promise<UndoPlan> {
    const restore: string[] = []
    const yours: string[] = []
    const laterHit = new Map<string, string[]>()
    for (const { path } of turn.files) {
      const last = later.findLast((t) => t.files.some((f) => f.path === path)) ?? turn
      const expected = await this.contentAt(last.snapshot, 'after', path)
      const now = await readFile(join(turn.snapshot.root, path)).catch(() => null)
      if (!same(now, expected)) {
        yours.push(path)
        continue
      }
      restore.push(path)
      for (const t of later) {
        if (t.files.some((f) => f.path === path)) laterHit.set(t.id, [...(laterHit.get(t.id) ?? []), path])
      }
    }
    return { restore, yours, later: [...laterHit].map(([id, files]) => ({ id, files })) }
  }

  /** Puts the plan's files back as they were before `turn`. Resolves to the plan it carried out. */
  async undo(turn: Turn, later: Turn[]): Promise<UndoPlan> {
    const plan = await this.plan(turn, later)
    for (const path of plan.restore) {
      const before = await this.contentAt(turn.snapshot, 'before', path)
      const at = join(turn.snapshot.root, path)
      if (before === null) await rm(at, { force: true })
      else {
        await mkdir(dirname(at), { recursive: true })
        await writeFile(at, before)
      }
    }
    return plan
  }

  /** A file as a snapshot had it, or null when it wasn't there. */
  private async contentAt(snapshot: TurnSnapshot, when: 'before' | 'after', path: string): Promise<Buffer | null> {
    if (snapshot.kind === 'git') {
      const commit = when === 'before' ? snapshot.before : snapshot.after
      if (!commit) return null
      return (this.deps.git ?? runGit)(['show', `${commit}:${path}`], snapshot.root).catch(() => null)
    }
    if (when === 'before' && !(await this.manifest(snapshot))[path]) return null
    return readFile(join(snapshot.dir, when, path)).catch(() => null)
  }

  /**
   * The working tree as a commit, without touching it: `git add -A` into a copy of the index (so
   * unchanged files aren't read again), then a tree and a commit, kept under refs/pockagent/.
   */
  private async commit(root: string, name: string): Promise<string> {
    const index = resolve(root, (await this.git(['rev-parse', '--git-path', 'index'], root)).trim())
    const scratch = join(tmpdir(), `pockagent-index-${name}-${process.pid}`)
    await copyFile(index, scratch).catch(() => {})
    try {
      const env = { GIT_INDEX_FILE: scratch, ...AUTHOR }
      await this.git(['add', '-A', '--', '.'], root, env)
      const tree = (await this.git(['write-tree'], root, env)).trim()
      const commit = (await this.git(['commit-tree', tree, '-m', `pockagent snapshot ${name}`], root, env)).trim()
      await this.git(['update-ref', `refs/pockagent/${name}`, commit], root)
      return commit
    } finally {
      await rm(scratch, { force: true })
    }
  }

  private async gitChanges(root: string, before: string, after: string): Promise<FileChange[]> {
    const status = await this.git(['diff', '--name-status', '--no-renames', before, after], root)
    const numbers = await this.git(['diff', '--numstat', '--no-renames', before, after], root)
    const counts = new Map(
      numbers
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const [added, removed, path] = line.split('\t')
          return [path!, { added: Number(added) || 0, removed: Number(removed) || 0 }] as const
        }),
    )
    return status
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [code, path] = line.split('\t') as [string, string]
        const kind = code.startsWith('A') ? 'added' : code.startsWith('D') ? 'deleted' : 'modified'
        return { path, status: kind, ...(counts.get(path) ?? { added: 0, removed: 0 }) }
      })
  }

  /** Lines added and removed between two files (either may be missing). */
  private async counts(before: string | null, after: string | null): Promise<{ added: number; removed: number }> {
    const out = await this.git(
      ['diff', '--numstat', '--no-index', '--', before ?? '/dev/null', after ?? '/dev/null'],
      tmpdir(),
    ).catch(() => '')
    const [added, removed] = out.split('\t')
    return { added: Number(added) || 0, removed: Number(removed) || 0 }
  }

  /** `path` inside the snapshot's folder, or null when it's elsewhere. */
  private inside(snapshot: TurnSnapshot, path: string): string | null {
    const rel = relative(snapshot.root, isAbsolute(path) ? path : join(snapshot.root, path))
    return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel : null
  }

  /** Outside git: the files copied this turn, each with whether it was there before. */
  private async manifest(snapshot: Extract<TurnSnapshot, { kind: 'copies' }>): Promise<Record<string, boolean>> {
    const text = await readFile(join(snapshot.dir, 'files.json'), 'utf8').catch(() => '{}')
    return JSON.parse(text) as Record<string, boolean>
  }

  private async saveManifest(
    snapshot: Extract<TurnSnapshot, { kind: 'copies' }>,
    files: Record<string, boolean>,
  ): Promise<void> {
    await mkdir(snapshot.dir, { recursive: true })
    await writeFile(join(snapshot.dir, 'files.json'), JSON.stringify(files))
  }
}

const same = (a: Buffer | null, b: Buffer | null): boolean => (a === null || b === null ? a === b : a.equals(b))
