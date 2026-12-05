import { findCommand, GLOBAL_COMMANDS, type MainCommandId, type WindowCommandId } from '@shared/commands'

type Handler = () => void | Promise<void>

/**
 * Runs commands by ID in the main process. The commands themselves are listed in
 * shared/commands.ts; this holds main's handler for each 'main' one, and hands 'window' ones to
 * the UI. Global shortcuts are saved in Settings by command ID, so a command with a `globalShortcut`
 * gets a rebindable system-wide shortcut.
 */
export class CommandRegistry {
  constructor(
    private handlers: Record<MainCommandId, Handler>,
    /** Asks the UI to run a command, e.g. by showing the window and sending it an event. */
    private forward: (id: WindowCommandId) => void,
    /** Tells you a command failed when nothing is waiting on it, e.g. with a toast. */
    private report: (error: Error) => void,
  ) {}

  async run(id: string): Promise<void> {
    const command = findCommand(id)
    if (!command) throw new Error(`There's no command called ${id}.`)
    if (command.runsIn === 'main') await this.handlers[command.id as MainCommandId]()
    else this.forward(command.id as WindowCommandId)
  }

  /** Runs a command nothing waits on, like one from a shortcut or the tray, and reports if it fails. */
  runAndReport(id: string): void {
    this.run(id).catch((error: unknown) => this.report(error instanceof Error ? error : new Error(String(error))))
  }

  /** Handlers for the commands that can have a system-wide shortcut, by ID. */
  globalHandlers(): Record<string, () => void> {
    return Object.fromEntries(GLOBAL_COMMANDS.map((c) => [c.id, () => this.runAndReport(c.id)]))
  }
}
