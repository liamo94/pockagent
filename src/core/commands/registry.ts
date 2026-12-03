import type { CommandInfo } from '@shared/types'

/**
 * Things you can do, each with an ID. One list feeds global shortcuts and Settings today, and
 * later ⌘K, slash commands, saved prompts and the menu bar (ROADMAP.md, Phase 2). Shortcuts
 * are saved in Settings by command ID, so adding a command with `global: true` is all it takes
 * to get a rebindable system-wide shortcut.
 */
export interface Command extends CommandInfo {
  run(): void | Promise<void>
}

export class CommandRegistry {
  private commands = new Map<string, Command>()

  register(...commands: Command[]): void {
    for (const command of commands) {
      if (this.commands.has(command.id)) throw new Error(`A command called ${command.id} already exists.`)
      this.commands.set(command.id, command)
    }
  }

  list(): CommandInfo[] {
    return [...this.commands.values()].map(({ id, title, global }) => ({ id, title, global }))
  }

  async run(id: string): Promise<void> {
    const command = this.commands.get(id)
    if (!command) throw new Error(`There's no command called ${id}.`)
    await command.run()
  }

  /** Handlers for the commands that can have a system-wide shortcut, by ID. */
  globalHandlers(): Record<string, () => void> {
    return Object.fromEntries(
      [...this.commands.values()].filter((c) => c.global).map((c) => [c.id, () => void this.run(c.id)]),
    )
  }
}
