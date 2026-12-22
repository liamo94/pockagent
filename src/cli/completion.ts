import { zshCompletion } from '@core/cli/completion'

/**
 * `pockagent completion zsh` (CLI review): prints the zsh completion script, for
 * `eval "$(pockagent completion zsh)"` in ~/.zshrc. Named as Settings installed the command
 * (`pockagent-dev` for a dev build).
 */
export function completion(shell: string | undefined): number {
  if (shell && shell !== 'zsh') {
    process.stderr.write(`pockagent: completion is for zsh, macOS's shell; there's none for ${shell} yet.\n`)
    return 2
  }
  process.stdout.write(zshCompletion(process.env.POCKAGENT_NAME || 'pockagent'))
  return 0
}
