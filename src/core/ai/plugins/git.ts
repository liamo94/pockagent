import { spawn } from 'node:child_process'

/**
 * Running git for plugins added from a git address (9.9): cloning one, and pulling its updates.
 * Through your login shell, as MCP servers are started, so the git on your PATH (and its sign-ins
 * for private repos) is the one used.
 */
export type Git = (args: string[], cwd: string) => Promise<string>

/** Which addresses can be cloned: https, ssh (`git@host:owner/repo`, `ssh://…`), and local paths in tests. */
export function checkGitUrl(url: string): void {
  if (!/^(https:\/\/\S+|ssh:\/\/\S+|git@[\w.-]+:\S+)$/.test(url.trim())) {
    throw new Error('Give a git address starting with https://, ssh:// or git@ (like git@github.com:owner/repo).')
  }
}

export const runGit: Git = (args, cwd) =>
  new Promise((resolve, reject) => {
    const shell = process.env.SHELL || '/bin/zsh'
    const child = spawn(shell, ['-l', '-c', 'exec git "$@"', 'git', ...args], {
      cwd,
      // No prompts for a password nobody can type: fail and say so.
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let out = ''
    let err = ''
    child.stdout.on('data', (chunk: Buffer) => (out += chunk))
    child.stderr.on('data', (chunk: Buffer) => (err += chunk))
    child.on('error', (error) => reject(new Error(`git couldn’t run: ${error.message}`)))
    child.on('close', (code) => {
      if (code === 0) resolve(out.trim())
      else reject(new Error(err.trim().split('\n').slice(-3).join('\n') || `git ${args[0]} failed (${code}).`))
    })
  })
