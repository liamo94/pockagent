/**
 * The command-line tool (10.8): `pockagent ask "…"` in a terminal asks the running app, over a Unix
 * socket only your user account can open, which holds the keys and the encrypted chats. One JSON
 * request line from the tool, then JSON lines back until the reply's done.
 */

export type CliRequest =
  | {
      command: 'ask'
      text: string
      /** What was piped in (`git diff | pockagent ask …`), attached as a text file. */
      piped?: string
      /** `provider/model`, or the default model. */
      model?: string
      /** A chat to carry on, or a new one. */
      chat?: string
    }
  | { command: 'open'; chat?: string }

export type CliLine =
  /** The chat it's in, first. */
  | { type: 'chat'; id: string }
  /** More of the reply's text, as it's written. */
  | { type: 'text'; text: string }
  /** A tool waits for your answer in the app. */
  | { type: 'waiting'; tool: string }
  | { type: 'done'; usage: { inputTokens: number; outputTokens: number; cost: number | null } | null }
  /** Stopped in the app before it finished. */
  | { type: 'stopped' }
  | { type: 'error'; message: string }
