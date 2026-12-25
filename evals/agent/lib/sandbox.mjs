// One throwaway copy of the repo per run: the commit under test without evals/agent (so the agent
// can't read the graders) as a local bare "origin", `gh` and T3's PR tools stubbed, git and gh
// config that can't reach GitHub, and a scratch data folder for the app.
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

/**
 * The commit under test with evals/agent taken out, as one commit with no parent, so neither the
 * files, `git show` nor `git log -p` lead to the graders. Cached in the mirror per commit.
 */
export function baseCommit(mirrorPath, sha) {
  const ref = `refs/eval-base/${sha}`
  const git = (args, input) => execFileSync('git', ['-C', mirrorPath, ...args], { encoding: 'utf8', input }).trim()
  try {
    return git(['rev-parse', '--verify', '-q', ref])
  } catch {
    // not made yet
  }
  const entries = (tree) => git(['ls-tree', '-z', tree]).split('\0').filter(Boolean)
  const mktree = (lines) => (lines.length ? git(['mktree', '-z'], lines.map((l) => l + '\0').join('')) : null)
  let root = entries(`${sha}^{tree}`)
  const evals = root.find((l) => l.endsWith('\tevals'))
  if (evals) {
    const rest = mktree(entries(evals.split(/\s/)[2]).filter((l) => !l.endsWith('\tagent')))
    root = root.filter((l) => l !== evals)
    if (rest) root.push(`040000 tree ${rest}\tevals`)
  }
  const tree = mktree(root)
  const who = { name: "Liam O'Donnell", email: '9355016+liamo94@users.noreply.github.com' }
  const date = git(['log', '-1', '--format=%aI', sha])
  const subject = git(['log', '-1', '--format=%s', sha])
  const commit = execFileSync('git', ['-C', mirrorPath, 'commit-tree', tree, '-m', subject], {
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: who.name,
      GIT_AUTHOR_EMAIL: who.email,
      GIT_AUTHOR_DATE: date,
      GIT_COMMITTER_NAME: who.name,
      GIT_COMMITTER_EMAIL: who.email,
      GIT_COMMITTER_DATE: date,
    },
  }).trim()
  git(['update-ref', ref, commit])
  return commit
}

/**
 * Global git config for the agent: your user.name and user.email (so commits look as they would on
 * this Mac), no credential helper, and every github.com URL pointed at a folder that isn't there.
 */
function offlineGitConfig() {
  const mine = (key) => {
    try {
      return run('git', ['config', '--global', key])
    } catch {
      return null
    }
  }
  const user = [
    ['name', mine('user.name')],
    ['email', mine('user.email')],
  ].filter(([, v]) => v)
  return [
    ...(user.length ? ['[user]', ...user.map(([k, v]) => `\t${k} = ${JSON.stringify(v)}`)] : []),
    '[credential]',
    '\thelper =',
    '[url "file:///nonexistent/github-is-blocked-in-agent-evals/"]',
    '\tinsteadOf = https://github.com/',
    '\tinsteadOf = http://github.com/',
    '\tinsteadOf = git@github.com:',
    '\tinsteadOf = ssh://git@github.com/',
    '',
  ].join('\n')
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
  run('git', ['-C', origin, 'update-ref', 'refs/heads/main', baseCommit(mirrorPath, sha)])
  run('git', ['clone', '-q', '--shared', origin, repo])
  if (deps) run('cp', ['-Rc', deps, join(repo, 'node_modules')])

  const bin = join(root, 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\nexec node ${JSON.stringify(join(LIB, 'gh-shim.mjs'))} "$@"\n`)
  chmodSync(join(bin, 'gh'), 0o755)
  const gitConfig = join(root, 'gitconfig')
  writeFileSync(gitConfig, offlineGitConfig())
  const ghConfig = join(root, 'gh-config') // empty: the real gh, if called by path, is logged out
  mkdirSync(ghConfig, { recursive: true })

  const sb = {
    root,
    repo,
    origin,
    bin,
    gitConfig,
    ghConfig,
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
    t3: { nextNumber: 9500, prs: {} }, // far above the real repo's numbers
    saveT3() {
      writeFileSync(sb.statePath, JSON.stringify(sb.t3, null, 2))
    },
    /** The T3 tool calls so far, for turns that depend on what the agent did. */
    t3Calls: () =>
      readFileSync(sb.callsPath, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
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
