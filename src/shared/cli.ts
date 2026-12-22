/**
 * The command-line tool (10.8): `pockagent ask "…"` in a terminal asks the running app, over a Unix
 * socket only your user account can open, which holds the keys and the encrypted chats. One JSON
 * request line from the tool, then JSON lines back until it's done.
 */

/** A file given with `-f`, as it was read: its name and its bytes in base64. */
export interface CliFile {
  name: string
  data: string
}

export type CliRequest =
  | {
      command: 'ask'
      text: string
      /** What was piped in (`git diff | pockagent ask …`), attached as a text file. */
      piped?: string
      /** Files given with `-f`, attached as if dropped on the window. */
      files?: CliFile[]
      /** `provider/model`, or the default model. */
      model?: string
      /** A chat to carry on, or a new one. */
      chat?: string
      /** Carries on the last chat the command line used (`-c`). */
      continue?: boolean
      /** A temporary chat (7.2): never saved, and gone when the reply ends. */
      temporary?: boolean
    }
  | { command: 'open'; chat?: string }
  /** The models `--model` takes. */
  | { command: 'models' }

export type CliLine =
  /** The chat it's in, first. */
  | { type: 'chat'; id: string }
  /** More of the reply's text, as it's written. */
  | { type: 'text'; text: string }
  /** What the reply is doing, in a few words ("Thinking…", "Read package.json"); empty once it writes. */
  | { type: 'activity'; text: string }
  /** A tool waits for your answer in the app. */
  | { type: 'waiting'; tool: string }
  /** One of the models `--model` takes. */
  | { type: 'model'; id: string; name: string; isDefault: boolean }
  | { type: 'done'; usage: { inputTokens: number; outputTokens: number; cost: number | null } | null }
  /** Stopped in the app before it finished. */
  | { type: 'stopped' }
  | { type: 'error'; message: string }
