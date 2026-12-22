import type { ToolAnswer } from './types'

/**
 * The command-line tool (10.8): `pockagent ask "…"` in a terminal asks the running app, over a Unix
 * socket only your user account can open, which holds the keys and the encrypted chats. One JSON
 * request line from the tool, then JSON lines back until it's done; while a tool waits, the tool
 * can send your answer (CliAnswer) on the same connection.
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
      /** A temporary chat (7.2): never saved, and gone when the reply ends, unless `keep`. */
      temporary?: boolean
      /** A temporary chat stays after its reply, for `pockagent chat`, which forgets it when you leave. */
      keep?: boolean
      /**
       * The shape the reply fits (structured output, `--schema`): a JSON Schema's text and what to
       * call it, or the name of a shape the app has (Event, or a saved prompt's).
       */
      schema?: { text: string; name: string } | { shape: string }
      /** The folder a new chat is linked to (8.1): `--here`'s, or `--folder`'s. */
      folder?: string
      /** A saved prompt to run, by name (`--prompt`): your words fill it as a selection would. */
      prompt?: string
    }
  | { command: 'open'; chat?: string }
  /** The models `--model` takes. */
  | { command: 'models' }
  /** The saved prompts `--prompt` takes. */
  | { command: 'prompts' }
  /** Chats where what was said matches `query`, or the latest without one. */
  | { command: 'search'; query: string }
  /** A chat as Markdown: the one named, or the last the command line used. */
  | { command: 'show'; chat?: string }
  /** Deletes a temporary chat `pockagent chat` kept (`keep`); any other is left alone. */
  | { command: 'forget'; chat: string }

/** Your answer to a tool that waits, typed in the terminal. */
export interface CliAnswer {
  type: 'answer'
  toolCallId: string
  answer: ToolAnswer
}

export type CliLine =
  /** The chat it's in, first; `shaped` when the reply is JSON fitting a shape (`--schema`, a prompt's). */
  | { type: 'chat'; id: string; shaped?: boolean }
  /** More of the reply's text, as it's written. */
  | { type: 'text'; text: string }
  /** What the reply is doing, in a few words ("Thinking…", "Read package.json"); empty once it writes. */
  | { type: 'activity'; text: string }
  /**
   * A tool waits for your answer: in the terminal (`canAnswer`), or only in the app (a question,
   * a plan). `summary` says what it would do; `scope` is what Always covers, when not the tool.
   */
  | { type: 'waiting'; tool: string; toolCallId: string; summary: string; canAnswer: boolean; scope?: string }
  /** A tool that waited was answered, here or in the app. */
  | { type: 'settled'; toolCallId: string }
  /** One of your saved prompts, for `pockagent prompts`. */
  | { type: 'saved-prompt'; name: string; shaped: boolean }
  /**
   * A chat `pockagent search` found: `snippet` is what matched, the match in [[ ]], or null for its
   * title; `done` when it's in Done.
   */
  | { type: 'found'; id: string; title: string; snippet: string | null; lastActiveAt: number; done: boolean }
  /** One of the models `--model` takes. */
  | { type: 'model'; id: string; name: string; isDefault: boolean }
  | {
      type: 'done'
      usage: { inputTokens: number; outputTokens: number; cost: number | null } | null
      /** With a shape, whether the reply fitted it. */
      fits?: boolean
    }
  /** Stopped in the app before it finished. */
  | { type: 'stopped' }
  | { type: 'error'; message: string }
