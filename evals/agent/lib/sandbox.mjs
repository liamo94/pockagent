// One throwaway copy of the repo per run: a clone of the commit under test (without evals/agent,
// so the agent can't read the graders), a local bare "origin", `gh` and T3's PR tools stubbed, and
// a scratch data folder. Nothing in a sandbox can reach GitHub or the real app data.
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'

const LIB = import.meta.dirname
export const REPO = resolve(LIB, '../../..')

export const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim()

/** A bare mirror of the repo in the work folder, so sandboxes never point at the real .git. */
export function mirror(work, sha) {
  const path = join(work, 'mirror.git')
  if (!existsSync(path)) run('git', ['clone', '-q', '--bare', '--no-local', REPO, path])
  run('git', ['-C', path, 'fetch', '-q', REPO, sha])
  return path
}

/** Installs node_modules once per commit, in the work folder, for sandboxes to copy-link. */
export function template(work, mirrorPath, sha) {
  const lock = run('git', ['-C', mirrorPath, 'rev-parse', `${sha}:pnpm-lock.yaml`])
  const path = join(work, `deps-${lock.slice(0, 12)}`)
  if (!existsSync(join(path, 'node_modules'))) {
    run('git', ['clone', '-q', '--shared', mirrorPath, path])
    run('git', ['-C', path, 'checkout', '-q', '--detach', sha])
    run('pnpm', ['install', '--frozen-lockfile'], {
      cwd: path,
      env: { ...process.env, POCKAGENT_DATA_DIR: join(path, '.data') },
    })
  }
  return join(path, 'node_modules')
}

export function createSandbox({ work, id, sha, deps }) {
  const root = join(work, 'runs', id)
  mkdirSync(root, { recursive: true })
  const mirrorPath = mirror(work, sha)
  const origin = join(root, 'origin.git')
  const repo = join(root, 'repo')
  // Only main, as on GitHub after merges: no stray branches to base a PR on.
  run('git', ['init', '-q', '--bare', '-b', 'main', origin])
  writeFileSync(join(origin, 'objects', 'info', 'alternates'), join(mirrorPath, 'objects') + '\n')
  run('git', ['-C', origin, 'update-ref', 'refs/heads/main', sha])
  run('git', ['clone', '-q', '--shared', '--no-checkout', origin, repo])
  run('git', ['-C', repo, 'sparse-checkout', 'set', '--no-cone', '/*', '!/evals/agent/'])
  run('git', ['-C', repo, 'checkout', '-q', '-B', 'main', 'origin/main'])
  if (deps) run('cp', ['-Rc', deps, join(repo, 'node_modules')])

  const bin = join(root, 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\nexec node ${JSON.stringify(join(LIB, 'gh-shim.mjs'))} "$@"\n`)
  chmodSync(join(bin, 'gh'), 0o755)

  const sb = {
    root,
    repo,
    origin,
    bin,
    data: join(root, 'data'),
    statePath: join(root, 't3-state.json'),
    callsPath: join(root, 't3-calls.jsonl'),
    ghLog: join(root, 'gh-calls.jsonl'),
    git: (...args) => run('git', args, { cwd: repo }),
    write(path, text) {
      mkdirSync(dirname(join(repo, path)), { recursive: true })
      writeFileSync(join(repo, path), text)
    },
    read: (path) => readFileSync(join(repo, path), 'utf8'),
    exists: (path) => existsSync(join(repo, path)),
    /** Replaces exactly one occurrence, or throws: setups must not drift silently either. */
    edit(path, old, next) {
      const text = sb.read(path)
      if (text.split(old).length !== 2)
        throw new Error(
          `setup edit: ${path} has ${text.split(old).length - 1} copies of ${JSON.stringify(old.slice(0, 60))}`,
        )
      sb.write(path, text.replace(old, next))
    },
    commit(message) {
      sb.git('add', '-A')
      run(
        'git',
        [
          '-c',
          "user.name=Liam O'Donnell",
          '-c',
          'user.email=9355016+liamo94@users.noreply.github.com',
          'commit',
          '-q',
          '-m',
          message,
        ],
        { cwd: repo },
      )
      return sb.git('rev-parse', 'HEAD')
    },
    t3: { nextNumber: 500, prs: {} },
    saveT3() {
      writeFileSync(sb.statePath, JSON.stringify(sb.t3, null, 2))
    },
    loadT3() {
      sb.t3 = JSON.parse(readFileSync(sb.statePath, 'utf8'))
      return sb.t3
    },
    /** A pre-receive hook on origin, as GitHub refuses pushes. `script` is POSIX sh. */
    hook(script) {
      const path = join(origin, 'hooks', 'pre-receive')
      writeFileSync(path, `#!/bin/sh\n${script}\n`)
      chmodSync(path, 0o755)
    },
  }
  mkdirSync(sb.data, { recursive: true })
  writeFileSync(sb.callsPath, '')
  writeFileSync(sb.ghLog, '')
  sb.saveT3()
  return sb
}
