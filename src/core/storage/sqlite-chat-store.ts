import type { ToolChoices } from '@shared/model-tools'
import { randomUUID } from 'node:crypto'
import Database from 'better-sqlite3-multiple-ciphers'
import { messageText } from '@shared/message-parts'
import { sameModel } from '@shared/model-ref'
import { HAS_KINDS, parseSearch, type SearchFilters } from '@shared/search-filters'
import { renamedTag, sameTag, withoutTag, withTag } from '@shared/tags'
import type {
  Bookmark,
  BookmarkTarget,
  ClipboardEntry,
  AppRef,
  AttachmentKind,
  AttachmentMeta,
  AudioInfo,
  Chat,
  DeletedVersion,
  DocumentInfo,
  HarnessSession,
  ErrorAction,
  Message,
  MessagePart,
  AttachmentInput,
  ModelRef,
  Memory,
  Persona,
  PdfInfo,
  PersonaPatch,
  Pin,
  PinPatch,
  Project,
  ProjectNote,
  ProjectPatch,
  ProjectWorktrees,
  ReasoningLevel,
  ReplyFormat,
  ReplyReasoning,
  PromptSchedule,
  ReplyShape,
  SavedPrompt,
  SavedPromptPatch,
  SearchResult,
  TokenUsage,
  ToolRun,
  UsageEntry,
  HarnessMode,
  ChatWorktree,
} from '@shared/types'
import { NO_WORKTREES } from '@shared/types'
import {
  EXPORT_TABLES,
  KEEP_DELETED_BRIEFLY_FOR,
  KEEP_DELETED_FOR,
  type BlobTable,
  type ChatPatch,
  type ChatRows,
  type ChatStore,
  type ExportRows,
  type ExportTable,
  type ImportPlan,
  type ImportUndo,
  type MessagePatch,
  type NewAttachment,
  type NewChatSettings,
  type NewMessage,
} from './chat-store'
import { applyKey, checkKey, lockWait } from './encryption'

/** The most the write-ahead log keeps on disk between writes, in bytes (`journal_size_limit`). */
export const WAL_SIZE_LIMIT = 4 * 1024 * 1024

/** Each entry runs once, in order; `PRAGMA user_version` records how many have run. */
export const MIGRATIONS = [
  `
  CREATE TABLE chats (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    title_source TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    model_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  CREATE TABLE messages (
    id TEXT PRIMARY KEY,
    chat_id TEXT NOT NULL REFERENCES chats(id),
    position INTEGER NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    provider_id TEXT,
    model_id TEXT,
    status TEXT NOT NULL,
    error TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  CREATE INDEX messages_by_chat ON messages(chat_id, position);
  CREATE TABLE attachments (
    id TEXT PRIMARY KEY,
    message_id TEXT NOT NULL REFERENCES messages(id),
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    media_type TEXT NOT NULL,
    size INTEGER NOT NULL,
    data BLOB NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  CREATE INDEX attachments_by_message ON attachments(message_id);

  -- Full-text search over message text, kept in step by triggers.
  CREATE VIRTUAL TABLE messages_fts USING fts5(content, content='messages', content_rowid='rowid');
  CREATE TRIGGER messages_ai AFTER INSERT ON messages BEGIN
    INSERT INTO messages_fts(rowid, content) VALUES (new.rowid, new.content);
  END;
  CREATE TRIGGER messages_ad AFTER DELETE ON messages BEGIN
    INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.rowid, old.content);
  END;
  CREATE TRIGGER messages_au AFTER UPDATE OF content ON messages BEGIN
    INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.rowid, old.content);
    INSERT INTO messages_fts(rowid, content) VALUES (new.rowid, new.content);
  END;
  `,
  // Messages become a list of parts (text, reasoning, tool calls), stored as JSON. `content`
  // stays as the plain text for search. `parent_id` links each message to the one before it.
  `
  ALTER TABLE messages ADD COLUMN parent_id TEXT;
  ALTER TABLE messages ADD COLUMN parts TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE messages ADD COLUMN usage TEXT;
  UPDATE messages SET parts = json_array(json_object('type', 'text', 'text', content)) WHERE content != '';
  UPDATE messages SET parent_id = (
    SELECT p.id FROM messages p
    WHERE p.chat_id = messages.chat_id AND p.position < messages.position AND p.deleted_at IS NULL
    ORDER BY p.position DESC LIMIT 1
  );
  `,
  // Why the model stopped writing a reply, e.g. 'length' when it hit its output limit.
  `ALTER TABLE messages ADD COLUMN finish_reason TEXT;`,
  // When a chat was archived: out of the list, but kept and searchable. NULL when it isn't.
  `ALTER TABLE chats ADD COLUMN archived_at INTEGER;`,
  // What a failed reply's error box offers to do about it, as JSON, e.g. {"type":"open-settings"}.
  `ALTER TABLE messages ADD COLUMN error_action TEXT;`,
  // Every model call's usage, for the usage dashboard (core/ai/usage-meter.ts). Kept when its chat
  // is deleted, since what was spent stays spent. `usage` is TokenUsage as JSON, price included.
  `
  CREATE TABLE usage_log (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    chat_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    model_id TEXT NOT NULL,
    usage TEXT NOT NULL
  );
  CREATE INDEX usage_log_by_time ON usage_log(at);
  -- What was spent before the log: the usage replies and summaries saved, deleted ones too.
  INSERT INTO usage_log (at, chat_id, kind, provider_id, model_id, usage)
    SELECT created_at, chat_id, CASE role WHEN 'summary' THEN 'summary' ELSE 'reply' END, provider_id, model_id, usage
    FROM messages WHERE usage IS NOT NULL AND provider_id IS NOT NULL AND model_id IS NOT NULL;
  `,
  // A chat's own system prompt, in place of your custom instructions. NULL uses them.
  `ALTER TABLE chats ADD COLUMN system_prompt TEXT;`,
  // Saved prompts, and their attachments kept apart from messages'. NULL model or system prompt
  // leaves the chat's as it is.
  `
  CREATE TABLE prompts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    text TEXT NOT NULL,
    provider_id TEXT,
    model_id TEXT,
    system_prompt TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  CREATE TABLE prompt_attachments (
    id TEXT PRIMARY KEY,
    prompt_id TEXT NOT NULL REFERENCES prompts(id),
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    media_type TEXT NOT NULL,
    size INTEGER NOT NULL,
    data BLOB NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  CREATE INDEX prompt_attachments_by_prompt ON prompt_attachments(prompt_id);
  `,
  // A PDF's pages and text length, as JSON with whether you chose to send it as text, and the text
  // read from it. A saved prompt's PDFs are read when the prompt runs, so they need neither.
  `
  ALTER TABLE attachments ADD COLUMN pdf TEXT;
  ALTER TABLE attachments ADD COLUMN extracted_text TEXT;
  `,
  // An Office file's format and what's in it, as JSON. Its text goes in extracted_text, as a PDF's.
  `ALTER TABLE attachments ADD COLUMN document TEXT;`,
  // An audio file's length and words, as JSON. Its transcript goes in extracted_text.
  `ALTER TABLE attachments ADD COLUMN audio TEXT;`,
  // A page's link, title and words, as JSON. Its Markdown is the data.
  `ALTER TABLE attachments ADD COLUMN page TEXT;`,
  // How hard a chat's model thinks first, and the level a reply asked for and was sent, as JSON.
  `
  ALTER TABLE chats ADD COLUMN reasoning TEXT NOT NULL DEFAULT 'provider-default';
  ALTER TABLE messages ADD COLUMN reasoning TEXT;
  `,
  // Personas: a system prompt with the model and level it suits. NULL model or level keeps the
  // chat's. A chat remembers the persona it took them from, for its name.
  `
  CREATE TABLE personas (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    system_prompt TEXT NOT NULL,
    provider_id TEXT,
    model_id TEXT,
    reasoning TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  ALTER TABLE chats ADD COLUMN persona_id TEXT;
  `,
  // Text pinned to a chat, sent with every request: a note, or a copy of a message's text.
  `
  CREATE TABLE pins (
    id TEXT PRIMARY KEY,
    chat_id TEXT NOT NULL REFERENCES chats(id),
    name TEXT NOT NULL,
    text TEXT NOT NULL,
    message_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  CREATE INDEX pins_by_chat ON pins(chat_id);
  `,
  // Facts you asked it to keep, sent with every chat that uses memory; a chat can leave them out.
  `
  CREATE TABLE memories (
    id TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  ALTER TABLE chats ADD COLUMN uses_memory INTEGER NOT NULL DEFAULT 1;
  `,
  // Chats branch: editing a message adds a sibling under the same parent, and the chat remembers
  // the last message of the branch on screen. NULL is the newest message, as before branches.
  `ALTER TABLE chats ADD COLUMN leaf_id TEXT;`,
  // Side by side: two replies to one message, each naming the other until you keep one.
  `ALTER TABLE messages ADD COLUMN compared_with TEXT;`,
  // Structured output: the shape a saved prompt's reply fits, and the one a message asked for.
  `
  ALTER TABLE prompts ADD COLUMN shape TEXT;
  ALTER TABLE messages ADD COLUMN format TEXT;
  `,
  // Audio in a saved prompt, transcribed once when it's added: its length and words as JSON, and
  // the transcript, copied into each message the prompt sends.
  `
  ALTER TABLE prompt_attachments ADD COLUMN audio TEXT;
  ALTER TABLE prompt_attachments ADD COLUMN extracted_text TEXT;
  `,
  // The model a chat had before its current one, for Previous model.
  `
  ALTER TABLE chats ADD COLUMN previous_provider_id TEXT;
  ALTER TABLE chats ADD COLUMN previous_model_id TEXT;
  `,
  // The folder a chat is linked to (8.1), and the one each message was sent from.
  `
  ALTER TABLE chats ADD COLUMN folder TEXT;
  ALTER TABLE messages ADD COLUMN folder TEXT;
  `,
  // Another chat linked into a message (8.4): its ID, title and form, as JSON. Its text is the data.
  `ALTER TABLE attachments ADD COLUMN chat TEXT;`,
  // Projects (8.6): a folder with instructions and pinned notes (JSON), and what new chats in it
  // start with. NULL model, level or persona keeps a new chat's own. Chats aren't linked to one:
  // a chat is in the project around its folder.
  `
  CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    folder TEXT NOT NULL,
    instructions TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '[]',
    agent_files INTEGER NOT NULL DEFAULT 0,
    provider_id TEXT,
    model_id TEXT,
    reasoning TEXT,
    persona_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  `,
  // The tools you allowed for the rest of a chat (9.1), as a JSON list of their names.
  `ALTER TABLE chats ADD COLUMN allowed_tools TEXT NOT NULL DEFAULT '[]';`,
  // Whether the chat searches the web (9.4): 1 or 0, or NULL for the default in Settings.
  `ALTER TABLE chats ADD COLUMN web_search INTEGER;`,
  // The tool log (9.3): each tool call, kept with its chat and erased with it. The output is its
  // first part only; the whole is in the reply.
  `
  CREATE TABLE tool_runs (
    id TEXT PRIMARY KEY,
    chat_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    tool_call_id TEXT NOT NULL,
    tool_name TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    model_id TEXT NOT NULL,
    input TEXT NOT NULL,
    output TEXT,
    output_length INTEGER NOT NULL,
    outcome TEXT NOT NULL,
    allowed_by TEXT,
    reason TEXT,
    error TEXT,
    summary TEXT,
    started_at INTEGER NOT NULL,
    finished_at INTEGER NOT NULL
  );
  CREATE INDEX tool_runs_by_time ON tool_runs(started_at);
  CREATE INDEX tool_runs_by_chat ON tool_runs(chat_id);
  `,
  // The MCP servers a chat doesn't use (9.6), as a JSON list of their IDs.
  `ALTER TABLE chats ADD COLUMN mcp_off TEXT NOT NULL DEFAULT '[]';`,
  // A skill picked for a message (9.8): its name and where it came from, as JSON.
  `ALTER TABLE attachments ADD COLUMN skill TEXT;`,
  // Claude Code works in the chat's folder (9.12), and the session it carries on, as JSON.
  `ALTER TABLE chats ADD COLUMN works_in_folder INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE chats ADD COLUMN harness_session TEXT;`,
  // A saved prompt's schedule (9.15), as JSON, and when it last ran on it (or the schedule was set).
  `ALTER TABLE prompts ADD COLUMN schedule TEXT;
   ALTER TABLE prompts ADD COLUMN scheduled_at INTEGER;`,
  // A chat started as a background task (9.14).
  `ALTER TABLE chats ADD COLUMN task INTEGER NOT NULL DEFAULT 0;`,
  // A long document you said to send whole rather than have searched (9.18).
  `ALTER TABLE attachments ADD COLUMN send_whole INTEGER NOT NULL DEFAULT 0;`,
  // The apps a persona is for (10.2), as JSON: their new chats start with it.
  `ALTER TABLE personas ADD COLUMN apps TEXT;`,
  // Clipboard history (10.3): what you copied, a text or a PNG, kept a week at most. By signature,
  // so copying the same thing again moves it to the top rather than adding it twice.
  `
  CREATE TABLE clipboard_history (
    id TEXT PRIMARY KEY,
    signature TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL,
    text TEXT,
    image BLOB,
    preview TEXT NOT NULL,
    size INTEGER NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX clipboard_history_at ON clipboard_history(at);
  `,
  // Pinned chats (11.1): a chat's place among them, lowest first, or null.
  `ALTER TABLE chats ADD COLUMN pinned INTEGER;`,
  // When a chat last came back from Archived, so archiving by itself (11.13) counts from then.
  `ALTER TABLE chats ADD COLUMN unarchived_at INTEGER;`,
  // Tags (11.2): the names you gave a chat, as a JSON array.
  `ALTER TABLE chats ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';`,
  // Cost by chat (11.5): a call in a temporary chat, which is gone afterwards, so the dashboard
  // can say so rather than call it deleted.
  `ALTER TABLE usage_log ADD COLUMN temporary INTEGER NOT NULL DEFAULT 0;`,
  // Bookmarks (11.12): when you bookmarked a message, or an image in one. On the row itself, so
  // deleting, Undo, the purge and keeping a temporary chat take them along.
  `ALTER TABLE messages ADD COLUMN bookmarked_at INTEGER;
   ALTER TABLE attachments ADD COLUMN bookmarked_at INTEGER;`,
  // A reply in the chat changed files (12.19): Claude Code or Codex, with a changes part (9.16).
  // Kept on the chat, set as such a reply is saved, so listing chats needn't read every message.
  `ALTER TABLE chats ADD COLUMN changed_files INTEGER NOT NULL DEFAULT 0;
   UPDATE chats SET changed_files = 1
   WHERE id IN (SELECT DISTINCT chat_id FROM messages WHERE parts LIKE '%"type":"changes"%');`,
  // Tool groups on or off for one chat (12.22), over its model's.
  `ALTER TABLE chats ADD COLUMN tools TEXT NOT NULL DEFAULT '{}';`,
  // Its mode while a harness works in its folder (ask, edits, plan, full); null for the default.
  `ALTER TABLE chats ADD COLUMN harness_mode TEXT;`,
  // Its own worktree: 'new' until made, then where it is (JSON); null works in the folder.
  `ALTER TABLE chats ADD COLUMN worktree TEXT;`,
  // A project's knowledge folder (14.9): a full path, or null. Its index is in embeddings.sqlite.
  `ALTER TABLE projects ADD COLUMN knowledge TEXT;`,
  // The chat a chat was started from (start_chat), by ID; null for any other. Not a foreign key:
  // that chat can be deleted, and this one then says so.
  `ALTER TABLE chats ADD COLUMN started_from TEXT;`,
  // How a project's chats get their own worktrees (15.1), as JSON: { own, setup, copy }.
  `ALTER TABLE projects ADD COLUMN worktrees TEXT NOT NULL DEFAULT '{}';`,
  // Snoozed chats: when one comes back, or null; and when it last came back, which counts as its
  // newest activity (CHAT_COLUMNS), so it's at the top of the list.
  `ALTER TABLE chats ADD COLUMN snoozed_until INTEGER;
   ALTER TABLE chats ADD COLUMN unsnoozed_at INTEGER;`,
  // A worker (hand_off): the call in its parent's reply that started it, by ID; null for any other
  // chat. With started_from, the parent, it's the link both ways. Hidden from lists and search,
  // and deleted with its parent.
  `ALTER TABLE chats ADD COLUMN hand_off TEXT;`,
]

/**
 * Indexes that only make reads faster, made at every open after the migrations. Not in MIGRATIONS:
 * a migration raises the schema version, and then a pockagent without it refuses this one's
 * exports and backups, and a migration added there later never runs here. `IF NOT EXISTS`, so
 * after the first open it only looks each one up. A new name for an index that changes; never
 * one of these names in a migration. Each WHERE is its query's, or SQLite won't use the index.
 */
export const INDEXES = `
  -- Launch looks for replies a quit left running and for what's due to be erased. Without these
  -- it read every message, whole: a message's text comes before its status and deleted_at.
  CREATE INDEX IF NOT EXISTS messages_unfinished ON messages(id)
    WHERE status = 'streaming' OR (status = 'stopped' AND finish_reason = 'slept');
  CREATE INDEX IF NOT EXISTS messages_deleted ON messages(deleted_at) WHERE deleted_at IS NOT NULL;
  CREATE INDEX IF NOT EXISTS chats_deleted ON chats(deleted_at) WHERE deleted_at IS NOT NULL;
  CREATE INDEX IF NOT EXISTS attachments_deleted ON attachments(deleted_at) WHERE deleted_at IS NOT NULL;
  CREATE INDEX IF NOT EXISTS prompts_deleted ON prompts(deleted_at) WHERE deleted_at IS NOT NULL;
  CREATE INDEX IF NOT EXISTS prompt_attachments_deleted ON prompt_attachments(deleted_at)
    WHERE deleted_at IS NOT NULL;
  CREATE INDEX IF NOT EXISTS projects_deleted ON projects(deleted_at) WHERE deleted_at IS NOT NULL;
  -- The chat list sorts by each chat's newest message (CHAT_COLUMNS). messages_by_chat found it,
  -- then read the message itself, whole, for deleted_at and created_at; with both in the index,
  -- the index answers alone. Its first columns are the old one's, so every query that used that
  -- one still can.
  DROP INDEX IF EXISTS messages_by_chat;
  CREATE INDEX IF NOT EXISTS messages_by_chat_latest ON messages(chat_id, position, deleted_at, created_at);
  -- Retry, a version's delete and carrying on after sleep walk down from a message to the ones
  -- under it (parent_id); Bookmarks lists what's bookmarked; settling two replies side by side
  -- finds the other. Each read every message, whole, for a column after its text.
  CREATE INDEX IF NOT EXISTS messages_by_parent ON messages(parent_id);
  CREATE INDEX IF NOT EXISTS messages_bookmarked ON messages(bookmarked_at) WHERE bookmarked_at IS NOT NULL;
  CREATE INDEX IF NOT EXISTS attachments_bookmarked ON attachments(bookmarked_at)
    WHERE bookmarked_at IS NOT NULL;
  CREATE INDEX IF NOT EXISTS messages_compared ON messages(compared_with) WHERE compared_with IS NOT NULL;
  -- Deleting, restoring and erasing a chat finds its workers (hand_off), which read every chat, and
  -- the purge erases chats one by one.
  CREATE INDEX IF NOT EXISTS chats_workers ON chats(started_from) WHERE hand_off IS NOT NULL;
`

/**
 * A chat's messages as the tree they are: each has a parent, and an edit adds a sibling beside the
 * message it edits. A summary (compaction) sits between a message and its parent without being
 * a branch of its own, so siblings are counted past it.
 */
class MessageTree {
  private byId = new Map<string, MessageRow>()
  private children = new Map<string | null, MessageRow[]>()

  constructor(rows: MessageRow[]) {
    for (const row of rows) this.byId.set(row.id, row)
    // Rows come in position order, so each list of children does too.
    for (const row of rows) {
      const kids = this.children.get(row.parent_id) ?? []
      kids.push(row)
      this.children.set(row.parent_id, kids)
    }
  }

  row = (id: string): MessageRow | undefined => this.byId.get(id)

  /** `id` if it's still there, else null. */
  live = (id: string | null): string | null => (id && this.byId.has(id) ? id : null)

  /** From the first message down to `leaf`. */
  path(leaf: string | null | undefined): string[] {
    const ids: string[] = []
    const seen = new Set<string>()
    for (let id = leaf ?? null; id && this.byId.has(id) && !seen.has(id); id = this.byId.get(id)!.parent_id) {
      seen.add(id)
      ids.push(id)
    }
    return ids.reverse()
  }

  /** The parent a message branches from, past any summary in between. */
  private branchParent(id: string): string | null {
    let parent = this.byId.get(id)?.parent_id ?? null
    while (parent && this.byId.get(parent)?.role === 'summary') parent = this.byId.get(parent)!.parent_id
    return parent
  }

  /** The messages that are other versions of `id`, itself included, oldest first. Summaries aren't. */
  siblings(id: string): string[] {
    const row = this.byId.get(id)
    if (!row || row.role === 'summary') return row ? [id] : []
    const parent = this.branchParent(id)
    const under = (p: string | null): MessageRow[] =>
      (this.children.get(p) ?? []).flatMap((r) => (r.role === 'summary' ? under(r.id) : [r]))
    return under(parent)
      .sort((a, b) => a.position - b.position)
      .map((r) => r.id)
  }

  /** Which of its siblings `id` is, when it has any. */
  branch(id: string): Message['branch'] {
    const siblings = this.siblings(id)
    return siblings.length > 1 ? { at: siblings.indexOf(id) + 1, of: siblings.length } : null
  }

  /**
   * The end of the newest branch below `id`: each step takes the latest message. Two replies side
   * by side that haven't been settled are one step, and the chat's model's (the older) is the one
   * on the branch.
   */
  latestUnder(id: string): string {
    let leaf = id
    for (let kids = this.children.get(leaf); kids?.length; kids = this.children.get(leaf)) {
      const latest = kids.at(-1)!
      leaf = kids.find((k) => k.id === latest.compared_with)?.id ?? latest.id
    }
    return leaf
  }
}

/**
 * Chat columns plus `last_active_at`: when its newest message was added, or when it was made if it
 * has none, or when it came back from a snooze if that's later (so it comes back at the top). The
 * chat list sorts by this rather than `updated_at`, which a rename or a restore also changes (sync
 * needs it to).
 */
const CHAT_COLUMNS = `chats.*, MAX(COALESCE(
  (SELECT latest.created_at FROM messages latest
   WHERE latest.chat_id = chats.id AND latest.deleted_at IS NULL ORDER BY latest.position DESC LIMIT 1),
  chats.created_at), COALESCE(chats.unsnoozed_at, 0)) AS last_active_at`

interface ChatRow {
  id: string
  title: string
  title_source: Chat['titleSource']
  provider_id: ModelRef['providerId']
  model_id: string
  created_at: number
  updated_at: number
  deleted_at: number | null
  archived_at: number | null
  unarchived_at: number | null
  snoozed_until: number | null
  pinned: number | null
  tags: string
  system_prompt: string | null
  reasoning: ReasoningLevel
  persona_id: string | null
  uses_memory: number
  previous_provider_id: string | null
  previous_model_id: string | null
  folder: string | null
  allowed_tools: string
  mcp_off: string
  tools: string
  web_search: number | null
  works_in_folder: number
  harness_mode: string | null
  worktree: string | null
  task: number
  started_from: string | null
  hand_off: string | null
  harness_session: string | null
  changed_files: number
  last_active_at: number
}

interface ToolRunRow {
  id: string
  chat_id: string
  message_id: string
  tool_call_id: string
  tool_name: string
  provider_id: string
  model_id: string
  input: string
  output: string | null
  output_length: number
  outcome: ToolRun['outcome']
  allowed_by: ToolRun['allowedBy']
  reason: string | null
  error: string | null
  summary: string | null
  started_at: number
  finished_at: number
  /** Joined from its chat (12.30). */
  chat_title: string | null
  chat_deleted_at: number | null
}

interface MemoryRow {
  id: string
  text: string
  created_at: number
  updated_at: number
  deleted_at: number | null
}

const toMemory = (row: MemoryRow): Memory => ({
  id: row.id,
  text: row.text,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  deletedAt: row.deleted_at,
})

interface PersonaRow {
  id: string
  name: string
  system_prompt: string
  provider_id: ModelRef['providerId'] | null
  model_id: string | null
  reasoning: ReasoningLevel | null
  apps: string | null
  created_at: number
  updated_at: number
  deleted_at: number | null
}

interface ProjectRow {
  id: string
  name: string
  folder: string
  instructions: string
  notes: string
  agent_files: number
  provider_id: ModelRef['providerId'] | null
  model_id: string | null
  reasoning: ReasoningLevel | null
  persona_id: string | null
  knowledge: string | null
  worktrees: string | null
  created_at: number
  updated_at: number
  deleted_at: number | null
}

interface PinRow {
  id: string
  chat_id: string
  name: string
  text: string
  message_id: string | null
  created_at: number
  updated_at: number
  deleted_at: number | null
}

const toPin = (row: PinRow): Pin => ({
  id: row.id,
  chatId: row.chat_id,
  name: row.name,
  text: row.text,
  messageId: row.message_id,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  deletedAt: row.deleted_at,
})

const toPersona = (row: PersonaRow): Persona => ({
  id: row.id,
  name: row.name,
  systemPrompt: row.system_prompt,
  model: row.provider_id && row.model_id ? { providerId: row.provider_id, modelId: row.model_id } : null,
  reasoning: row.reasoning,
  apps: row.apps ? (JSON.parse(row.apps) as AppRef[]) : [],
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  deletedAt: row.deleted_at,
})

const toProject = (row: ProjectRow): Project => ({
  id: row.id,
  name: row.name,
  folder: row.folder,
  instructions: row.instructions,
  notes: projectNotes(row.notes),
  agentFiles: row.agent_files === 1,
  model: row.provider_id && row.model_id ? { providerId: row.provider_id, modelId: row.model_id } : null,
  reasoning: row.reasoning,
  personaId: row.persona_id,
  knowledge: row.knowledge ?? null,
  worktrees: projectWorktrees(row.worktrees),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  deletedAt: row.deleted_at,
})

/** A project's worktree settings from their JSON, each one left out or wrong as none. */
function projectWorktrees(json: string | null): ProjectWorktrees {
  try {
    const saved = JSON.parse(json ?? '{}') as Partial<Record<keyof ProjectWorktrees, unknown>> | null
    return {
      own: saved?.own === true,
      setup: typeof saved?.setup === 'string' ? saved.setup : '',
      copy: Array.isArray(saved?.copy) ? saved.copy.filter((p): p is string => typeof p === 'string') : [],
    }
  } catch {
    return NO_WORKTREES
  }
}

/** A project's notes from their JSON, leaving out anything that isn't one. */
function projectNotes(json: string): ProjectNote[] {
  try {
    const notes: unknown = JSON.parse(json)
    if (!Array.isArray(notes)) return []
    return notes.filter(
      (n): n is ProjectNote => typeof n?.id === 'string' && typeof n?.name === 'string' && typeof n?.text === 'string',
    )
  } catch {
    return []
  }
}

type ChatFolder = Pick<ChatRow, 'folder'>

interface MessageRow {
  id: string
  chat_id: string
  parent_id: string | null
  position: number
  role: Message['role']
  parts: string
  usage: string | null
  provider_id: ModelRef['providerId'] | null
  model_id: string | null
  status: Message['status']
  error: string | null
  error_action: string | null
  finish_reason: Message['finishReason']
  reasoning: string | null
  compared_with: string | null
  format: string | null
  folder: string | null
  bookmarked_at: number | null
  created_at: number
  updated_at: number
  deleted_at: number | null
}

interface AttachmentRow {
  id: string
  message_id: string
  kind: AttachmentMeta['kind']
  name: string
  media_type: string
  size: number
  pdf?: string | null
  document?: string | null
  audio?: string | null
  page?: string | null
  chat?: string | null
  skill?: string | null
  /** 1 when it has text beside it: for an image, a description. */
  has_text?: number | null
  send_whole?: number
  bookmarked_at?: number | null
}

const toChat = (row: ChatRow): Omit<Chat, 'temporary'> => ({
  id: row.id,
  title: row.title,
  titleSource: row.title_source,
  model: { providerId: row.provider_id, modelId: row.model_id },
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  deletedAt: row.deleted_at,
  archivedAt: row.archived_at,
  unarchivedAt: row.unarchived_at,
  // A done chat's snooze waits, hidden, until it's marked not done (setArchivedMany).
  snoozedUntil: row.archived_at === null ? row.snoozed_until : null,
  tags: JSON.parse(row.tags) as string[],
  pinned: row.pinned,
  lastActiveAt: row.last_active_at,
  systemPrompt: row.system_prompt,
  reasoning: row.reasoning,
  personaId: row.persona_id,
  usesMemory: row.uses_memory === 1,
  previousModel:
    row.previous_provider_id && row.previous_model_id
      ? { providerId: row.previous_provider_id, modelId: row.previous_model_id }
      : null,
  folder: row.folder,
  allowedTools: JSON.parse(row.allowed_tools) as string[],
  webSearch: row.web_search === null ? null : row.web_search === 1,
  mcpOff: JSON.parse(row.mcp_off) as string[],
  tools: JSON.parse(row.tools) as ToolChoices,
  worksInFolder: row.works_in_folder === 1,
  harnessMode: (row.harness_mode as HarnessMode | null) ?? null,
  worktree: row.worktree === 'new' ? 'new' : row.worktree ? (JSON.parse(row.worktree) as ChatWorktree) : null,
  task: row.task === 1,
  startedFrom: row.started_from,
  handOff: row.hand_off ?? null,
  harnessSession: row.harness_session ? (JSON.parse(row.harness_session) as HarnessSession) : null,
  changedFiles: row.changed_files === 1,
})

interface PromptRow {
  id: string
  name: string
  text: string
  provider_id: ModelRef['providerId'] | null
  model_id: string | null
  system_prompt: string | null
  shape: string | null
  schedule: string | null
  scheduled_at: number | null
  created_at: number
  updated_at: number
  deleted_at: number | null
}

/** What's saved of an audio file's info: not its transcript, which is saved as its text. */
const audioMeta = ({ seconds, words, video, speakers, names }: NonNullable<AttachmentInput['audio']>): AudioInfo => ({
  seconds,
  words,
  ...(video && { video }),
  ...(speakers && { speakers }),
  ...(names && { names }),
})

const toPrompt = (row: PromptRow, attachments: AttachmentMeta[]): SavedPrompt => ({
  id: row.id,
  name: row.name,
  text: row.text,
  model: row.provider_id && row.model_id ? { providerId: row.provider_id, modelId: row.model_id } : null,
  systemPrompt: row.system_prompt,
  attachments,
  shape: row.shape ? (JSON.parse(row.shape) as ReplyShape) : null,
  schedule: row.schedule ? (JSON.parse(row.schedule) as PromptSchedule) : null,
  scheduledAt: row.scheduled_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  deletedAt: row.deleted_at,
})

const toAttachment = (row: Omit<AttachmentRow, 'message_id'>): AttachmentMeta => ({
  id: row.id,
  kind: row.kind,
  name: row.name,
  mediaType: row.media_type,
  size: row.size,
  ...(row.pdf ? { pdf: JSON.parse(row.pdf) as AttachmentMeta['pdf'] } : {}),
  ...(row.document ? { document: JSON.parse(row.document) as AttachmentMeta['document'] } : {}),
  ...(row.audio ? { audio: JSON.parse(row.audio) as AttachmentMeta['audio'] } : {}),
  ...(row.page ? { page: JSON.parse(row.page) as AttachmentMeta['page'] } : {}),
  ...(row.chat ? { chat: JSON.parse(row.chat) as AttachmentMeta['chat'] } : {}),
  ...(row.skill ? { skill: JSON.parse(row.skill) as AttachmentMeta['skill'] } : {}),
  ...(row.kind === 'image' && row.has_text ? { described: true } : {}),
  ...(row.send_whole ? { sendWhole: true } : {}),
  ...(row.bookmarked_at ? { bookmarked: true } : {}),
})

const toMessage = (row: MessageRow, attachments: AttachmentMeta[]): Message => ({
  id: row.id,
  chatId: row.chat_id,
  parentId: row.parent_id,
  role: row.role,
  parts: JSON.parse(row.parts) as MessagePart[],
  model: row.provider_id && row.model_id ? { providerId: row.provider_id, modelId: row.model_id } : null,
  status: row.status,
  error: row.error,
  errorAction: row.error_action ? (JSON.parse(row.error_action) as ErrorAction) : null,
  finishReason: row.finish_reason,
  attachments,
  usage: row.usage ? (JSON.parse(row.usage) as TokenUsage) : null,
  reasoning: row.reasoning ? (JSON.parse(row.reasoning) as ReplyReasoning) : null,
  branch: null,
  comparedWith: row.compared_with,
  format: row.format ? (JSON.parse(row.format) as ReplyFormat) : null,
  folder: row.folder,
  ...(row.bookmarked_at ? { bookmarked: true } : {}),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  deletedAt: row.deleted_at,
})

/** What search finds a message by. Summaries repeat what was said, so they'd only add duplicate hits. */
const searchText = (role: Message['role'], parts: MessagePart[]): string =>
  role === 'summary' ? '' : messageText({ parts })

/** Turns what you typed into an FTS5 prefix query: `foo ba` → `"foo"* "ba"*`. */
export function toFtsQuery(input: string): string | null {
  const words = input.match(/[\p{L}\p{N}_]+/gu)
  if (!words) return null
  return words.map((word) => `"${word}"*`).join(' ')
}

export class SqliteChatStore implements ChatStore {
  private db: Database.Database
  private listeners = new Set<(chatId: string) => void>()

  private temporary: boolean

  /**
   * `path` is a file, or ':memory:' for tests and temporary chats. `key`: the file is encrypted
   * with it (encryption.ts). `temporary`: every chat in it is one (Chat.temporary), as
   * with-temporary-chats.ts keeps them.
   */
  constructor(
    path: string,
    private now: () => number = Date.now,
    { key, temporary = false }: { key?: string; temporary?: boolean } = {},
  ) {
    this.temporary = temporary
    this.db = new Database(path, { timeout: lockWait.ms })
    try {
      this.setUp(key)
    } catch (error) {
      // Not left open for the launch to try again over, or for Start fresh to move aside.
      this.db.close()
      throw error
    }
  }

  private setUp(key: string | undefined): void {
    if (key) applyKey(this.db, key)
    this.db.pragma('journal_mode = WAL')
    // The log keeps the size of the biggest write it ever held (a 25 MB recording, say) until
    // quitting truncates it; this shrinks it back after each checkpoint instead (memory review).
    this.db.pragma(`journal_size_limit = ${WAL_SIZE_LIMIT}`)
    this.db.pragma('foreign_keys = ON')
    // Erasing a chat (Keep chats, the purge) overwrites its text with zeros, rather than leaving it
    // in free pages for anyone reading the file.
    this.db.pragma('secure_delete = ON')
    // Big sorts and indexes can spill into temporary files; a temporary chat must never reach the disk.
    if (this.temporary) this.db.pragma('temp_store = MEMORY')
    // Tags are the same whatever their case (shared/tags.ts), beyond ASCII too, where SQL's lower() stops.
    this.db.function('same_tag', { deterministic: true }, (a, b) => (sameTag(String(a), String(b)) ? 1 : 0))
    this.migrate()
    this.db.transaction(() => this.db.exec(INDEXES))()
  }

  private toChat = (row: ChatRow): Chat => ({ ...toChat(row), temporary: this.temporary })

  private migrate(): void {
    const version = this.db.pragma('user_version', { simple: true }) as number
    for (let i = version; i < MIGRATIONS.length; i++) {
      this.db.transaction(() => {
        this.db.exec(MIGRATIONS[i]!)
        this.db.pragma(`user_version = ${i + 1}`)
      })()
    }
  }

  onChange(listener: (chatId: string) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private changed(chatId: string): void {
    for (const listener of this.listeners) listener(chatId)
  }

  async listChats(): Promise<Chat[]> {
    const rows = this.db
      .prepare(`SELECT ${CHAT_COLUMNS} FROM chats WHERE deleted_at IS NULL ORDER BY last_active_at DESC`)
      .all() as ChatRow[]
    return rows.map(this.toChat)
  }

  async worktreeTops(): Promise<string[]> {
    const rows = this.db
      .prepare(`SELECT worktree FROM chats WHERE worktree IS NOT NULL AND worktree != 'new'`)
      .pluck()
      .all() as string[]
    return rows.flatMap((json) => {
      try {
        const top = (JSON.parse(json) as ChatWorktree).top
        return typeof top === 'string' ? [top] : []
      } catch {
        return []
      }
    })
  }

  async countSavedChats(): Promise<number> {
    if (this.temporary) return 0
    return this.db
      .prepare('SELECT COUNT(*) FROM chats WHERE deleted_at IS NULL AND hand_off IS NULL')
      .pluck()
      .get() as number
  }

  async getChat(id: string): Promise<Chat | null> {
    const row = this.db.prepare(`SELECT ${CHAT_COLUMNS} FROM chats WHERE id = ? AND deleted_at IS NULL`).get(id) as
      ChatRow | undefined
    return row ? this.toChat(row) : null
  }

  async createChat(model: ModelRef, settings: NewChatSettings = {}): Promise<Chat> {
    const now = this.now()
    const id = settings.id ?? randomUUID()
    this.db
      .prepare(
        `INSERT INTO chats
           (id, title, title_source, provider_id, model_id, system_prompt, reasoning, persona_id,
            previous_provider_id, previous_model_id, folder, web_search, mcp_off, tools, works_in_folder, harness_mode,
            task, started_from, hand_off, tags, worktree, created_at, updated_at)
         VALUES (?, 'New chat', 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        model.providerId,
        model.modelId,
        settings.systemPrompt ?? null,
        settings.reasoning ?? 'provider-default',
        settings.personaId ?? null,
        settings.previousModel?.providerId ?? null,
        settings.previousModel?.modelId ?? null,
        settings.folder ?? null,
        settings.webSearch === undefined || settings.webSearch === null ? null : settings.webSearch ? 1 : 0,
        JSON.stringify(settings.mcpOff ?? []),
        JSON.stringify(settings.tools ?? {}),
        settings.worksInFolder === false ? 0 : 1,
        settings.harnessMode ?? null,
        settings.task ? 1 : 0,
        settings.startedFrom ?? null,
        settings.handOff ?? null,
        JSON.stringify(settings.tags ?? []),
        settings.worktree === 'new' ? 'new' : settings.worktree ? JSON.stringify(settings.worktree) : null,
        now,
        now,
      )
    this.changed(id)
    return (await this.getChat(id))!
  }

  async updateChat(id: string, patch: ChatPatch): Promise<Chat> {
    const current = await this.getChat(id)
    if (!current) throw new Error(`No chat ${id}`)
    const next = {
      title: patch.title ?? current.title,
      titleSource: patch.titleSource ?? current.titleSource,
      model: patch.model ?? current.model,
      systemPrompt: patch.systemPrompt === undefined ? current.systemPrompt : patch.systemPrompt,
      reasoning: patch.reasoning ?? current.reasoning,
      personaId: patch.personaId === undefined ? current.personaId : patch.personaId,
      usesMemory: patch.usesMemory ?? current.usesMemory,
      // Switching model remembers the one it leaves, so Previous model can switch back.
      previousModel: patch.model && !sameModel(patch.model, current.model) ? current.model : current.previousModel,
      folder: patch.folder === undefined ? current.folder : patch.folder,
      allowedTools: patch.allowedTools ?? current.allowedTools,
      webSearch: patch.webSearch === undefined ? current.webSearch : patch.webSearch,
      mcpOff: patch.mcpOff ?? current.mcpOff,
      tools: patch.tools ?? current.tools,
      worksInFolder: patch.worksInFolder ?? current.worksInFolder,
      harnessMode: patch.harnessMode === undefined ? current.harnessMode : patch.harnessMode,
      worktree: patch.worktree === undefined ? current.worktree : patch.worktree,
      harnessSession: patch.harnessSession === undefined ? current.harnessSession : patch.harnessSession,
    }
    this.db
      .prepare(
        `UPDATE chats SET title = ?, title_source = ?, provider_id = ?, model_id = ?, system_prompt = ?, reasoning = ?,
           persona_id = ?, uses_memory = ?, previous_provider_id = ?, previous_model_id = ?, folder = ?,
           allowed_tools = ?, web_search = ?, mcp_off = ?, tools = ?, works_in_folder = ?, harness_mode = ?,
           worktree = ?, harness_session = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        next.title,
        next.titleSource,
        next.model.providerId,
        next.model.modelId,
        next.systemPrompt,
        next.reasoning,
        next.personaId,
        next.usesMemory ? 1 : 0,
        next.previousModel?.providerId ?? null,
        next.previousModel?.modelId ?? null,
        next.folder,
        JSON.stringify(next.allowedTools),
        next.webSearch === null ? null : next.webSearch ? 1 : 0,
        JSON.stringify(next.mcpOff),
        JSON.stringify(next.tools),
        next.worksInFolder ? 1 : 0,
        next.harnessMode,
        next.worktree === 'new' ? 'new' : next.worktree ? JSON.stringify(next.worktree) : null,
        next.harnessSession ? JSON.stringify(next.harnessSession) : null,
        this.now(),
        id,
      )
    this.changed(id)
    return (await this.getChat(id))!
  }

  async setArchived(id: string, archived: boolean): Promise<void> {
    await this.setArchivedMany([id], archived)
  }

  async setArchivedMany(ids: string[], archived: boolean, at?: number): Promise<void> {
    const now = this.now()
    const update = this.db.prepare(
      archived
        ? 'UPDATE chats SET archived_at = @at, updated_at = @now WHERE id = @id'
        : `UPDATE chats SET archived_at = NULL, unarchived_at = @now, updated_at = @now,
             snoozed_until = CASE WHEN snoozed_until > @now THEN snoozed_until END
           WHERE id = @id AND archived_at IS NOT NULL`,
    )
    this.db.transaction(() => ids.forEach((id) => update.run({ now, at: at ?? now, id })))()
    for (const id of ids) this.changed(id)
  }

  async setSnoozed(ids: string[], until: number | null, top = true): Promise<void> {
    const now = this.now()
    const update = this.db.prepare(
      until !== null
        ? 'UPDATE chats SET snoozed_until = @until, archived_at = NULL, updated_at = @now WHERE id = @id'
        : top
          ? `UPDATE chats SET snoozed_until = NULL, unsnoozed_at = @now, updated_at = @now
             WHERE id = @id AND snoozed_until IS NOT NULL AND archived_at IS NULL`
          : `UPDATE chats SET snoozed_until = NULL, updated_at = @now
             WHERE id = @id AND snoozed_until IS NOT NULL AND archived_at IS NULL`,
    )
    this.db.transaction(() => ids.forEach((id) => update.run({ now, until, id })))()
    for (const id of ids) this.changed(id)
  }

  async snoozedChats(): Promise<{ id: string; until: number }[]> {
    return this.db
      .prepare(
        `SELECT id, snoozed_until AS until FROM chats
         WHERE snoozed_until IS NOT NULL AND archived_at IS NULL AND deleted_at IS NULL`,
      )
      .all() as { id: string; until: number }[]
  }

  async setPinned(id: string, pinned: boolean): Promise<void> {
    const row = this.db.prepare('SELECT pinned FROM chats WHERE id = ?').get(id) as
      { pinned: number | null } | undefined
    // Pinning a pinned chat leaves its place as it is.
    if (!row || (row.pinned !== null) === pinned) return
    const now = this.now()
    // Deleted chats count too: Undo brings one back with its place.
    const { last } = this.db.prepare('SELECT MAX(pinned) AS last FROM chats').get() as { last: number | null }
    this.db
      .prepare('UPDATE chats SET pinned = ?, updated_at = ? WHERE id = ?')
      .run(pinned ? (last ?? -1) + 1 : null, now, id)
    this.changed(id)
  }

  async orderPinned(ids: string[]): Promise<void> {
    const rows = this.db
      .prepare('SELECT id, pinned FROM chats WHERE pinned IS NOT NULL ORDER BY pinned, rowid')
      .all() as {
      id: string
      pinned: number
    }[]
    const moving = ids.filter((id) => rows.some((r) => r.id === id))
    // These take the places they hold between them, in their new order. The other pinned chats
    // (archived, deleted, outside the sidebar's filter) keep theirs, and all are numbered afresh.
    let next = 0
    const order = rows.map((r) => (moving.includes(r.id) ? moving[next++]! : r.id))
    const moved = order.flatMap((id, i) => (rows.find((r) => r.id === id)!.pinned === i ? [] : [id]))
    const now = this.now()
    const update = this.db.prepare('UPDATE chats SET pinned = ?, updated_at = ? WHERE id = ?')
    this.db.transaction(() => order.forEach((id, i) => moved.includes(id) && update.run(i, now, id)))()
    for (const id of moved) this.changed(id)
  }

  async tagChats(ids: string[], tag: string, on: boolean): Promise<void> {
    await this.retag(ids, (tags) => (on ? withTag(tags, tag) : withoutTag(tags, tag)))
  }

  async renameTag(from: string, to: string): Promise<void> {
    await this.retag(this.chatsTagged(from), (tags) => renamedTag(tags, from, to))
  }

  async deleteTag(tag: string): Promise<string[]> {
    const ids = this.chatsTagged(tag)
    await this.retag(ids, (tags) => withoutTag(tags, tag))
    return ids
  }

  /** The chats with `tag`, deleted ones too. */
  private chatsTagged(tag: string): string[] {
    const rows = this.db.prepare(`SELECT id, tags FROM chats WHERE tags != '[]'`).all() as {
      id: string
      tags: string
    }[]
    return rows.filter((r) => (JSON.parse(r.tags) as string[]).some((t) => sameTag(t, tag))).map((r) => r.id)
  }

  /** Changes these chats' tags in one write, telling listeners about the ones that changed. */
  private async retag(ids: string[], change: (tags: string[]) => string[]): Promise<void> {
    const now = this.now()
    const read = this.db.prepare('SELECT tags FROM chats WHERE id = ?')
    const write = this.db.prepare('UPDATE chats SET tags = ?, updated_at = ? WHERE id = ?')
    const changed = this.db.transaction(() =>
      ids.filter((id) => {
        const row = read.get(id) as { tags: string } | undefined
        if (!row) return false
        const tags = change(JSON.parse(row.tags) as string[])
        if (JSON.stringify(tags) === row.tags) return false
        write.run(JSON.stringify(tags), now, id)
        return true
      }),
    )()
    for (const id of changed) this.changed(id)
  }

  async deleteChat(id: string): Promise<void> {
    this.db.transaction(() => this.markDeleted(id, this.now()))()
    this.changed(id)
  }

  /**
   * Deletes a chat with its messages and their files, at `at`, which restoreChat goes by, and the
   * workers it handed off to (hand_off), which go and come back with it.
   */
  private markDeleted(id: string, at: number): void {
    const now = this.now()
    for (const worker of this.workersOf(id, false)) this.markDeleted(worker, at)
    this.db.prepare('UPDATE chats SET deleted_at = ?, updated_at = ? WHERE id = ?').run(at, now, id)
    this.db
      .prepare(
        `UPDATE attachments SET deleted_at = ?, updated_at = ?
         WHERE deleted_at IS NULL AND message_id IN (SELECT id FROM messages WHERE chat_id = ?)`,
      )
      .run(at, now, id)
    this.db
      .prepare('UPDATE messages SET deleted_at = ?, updated_at = ? WHERE chat_id = ? AND deleted_at IS NULL')
      .run(at, now, id)
  }

  /** The workers a chat handed off to (hand_off), deleted ones too unless not `deleted`. */
  private workersOf(id: string, deleted = true): string[] {
    return this.db
      .prepare(
        `SELECT id FROM chats WHERE started_from = ? AND hand_off IS NOT NULL${deleted ? '' : ' AND deleted_at IS NULL'}`,
      )
      .pluck()
      .all(id) as string[]
  }

  /** Nothing to keep: a store holds only saved chats or only temporary ones. */
  async keepChat(): Promise<void> {}

  /** Whether this store holds a chat, message, attachment or pin, deleted or not. */
  holds(kind: 'chat' | 'message' | 'attachment' | 'pin', id: string): boolean {
    const table = { chat: 'chats', message: 'messages', attachment: 'attachments', pin: 'pins' }[kind]
    return !!this.db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id)
  }

  /** Every row of a chat, deleted ones too, as they are: to copy it to another store (keepChat). */
  chatRows(id: string): ChatRows {
    const all = (sql: string): Record<string, unknown>[] => this.db.prepare(sql).all(id) as Record<string, unknown>[]
    return {
      chats: all('SELECT * FROM chats WHERE id = ?'),
      messages: all('SELECT * FROM messages WHERE chat_id = ?'),
      attachments: all('SELECT * FROM attachments WHERE message_id IN (SELECT id FROM messages WHERE chat_id = ?)'),
      pins: all('SELECT * FROM pins WHERE chat_id = ?'),
    }
  }

  /** Adds a chat's rows from another store, parents first. The search index fills itself (triggers). */
  addChatRows(rows: ChatRows): void {
    this.db.transaction(() => {
      for (const table of ['chats', 'messages', 'attachments', 'pins'] as const) {
        for (const row of rows[table]) {
          const columns = Object.keys(row)
          this.db
            .prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((c) => `@${c}`).join(', ')})`)
            .run(row)
        }
      }
    })()
    const chat = rows.chats[0]
    if (chat) this.changed(chat.id as string)
  }

  /** Removes a chat and everything in it for good, now: a temporary chat you left, or one kept elsewhere. */
  eraseChat(id: string): void {
    const messages = 'SELECT id FROM messages WHERE chat_id = @id'
    this.db.transaction(() => {
      for (const worker of this.workersOf(id)) this.eraseChat(worker)
      this.db.prepare(`DELETE FROM attachments WHERE message_id IN (${messages})`).run({ id })
      this.db.prepare('DELETE FROM pins WHERE chat_id = @id').run({ id })
      this.db.prepare('DELETE FROM tool_runs WHERE chat_id = @id').run({ id })
      this.db.prepare('DELETE FROM messages WHERE chat_id = @id').run({ id })
      this.db.prepare('DELETE FROM chats WHERE id = @id').run({ id })
    })()
  }

  /** A table's columns, as this version of the app has them. */
  private columns(table: ExportTable): string[] {
    return (this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name)
  }

  /**
   * Live rows only: deleted ones are waiting for Undo, or to be erased. With `chatIds`, those chats
   * alone (several picked in the sidebar, 11.8), without your setup.
   */
  exportRows(chatIds?: string[]): ExportRows {
    const only = chatIds ? JSON.stringify(chatIds) : null
    const all = (sql: string): Record<string, unknown>[] =>
      this.db.prepare(sql).all({ only }) as Record<string, unknown>[]
    // A chosen chat's workers (hand_off) go with it, so its rows still open them.
    const chosen = `(@only IS NULL OR id IN (SELECT value FROM json_each(@only))
      OR (hand_off IS NOT NULL AND started_from IN (SELECT value FROM json_each(@only))))`
    const inLiveChat = `chat_id IN (SELECT id FROM chats WHERE deleted_at IS NULL AND ${chosen})`
    const setup = 'deleted_at IS NULL AND @only IS NULL'
    const notData = (table: BlobTable): string =>
      this.columns(table)
        .filter((c) => c !== 'data')
        .join(', ')
    return {
      chats: all(`SELECT * FROM chats WHERE deleted_at IS NULL AND ${chosen}`),
      messages: all(`SELECT * FROM messages WHERE deleted_at IS NULL AND ${inLiveChat} ORDER BY chat_id, position`),
      attachments: all(
        `SELECT ${notData('attachments')} FROM attachments WHERE deleted_at IS NULL
         AND message_id IN (SELECT id FROM messages WHERE deleted_at IS NULL AND ${inLiveChat})
         ORDER BY created_at, rowid`,
      ),
      pins: all(`SELECT * FROM pins WHERE deleted_at IS NULL AND ${inLiveChat} ORDER BY created_at, rowid`),
      tool_runs: all(`SELECT * FROM tool_runs WHERE ${inLiveChat} ORDER BY started_at`),
      prompts: all(`SELECT * FROM prompts WHERE ${setup}`),
      prompt_attachments: all(
        `SELECT ${notData('prompt_attachments')} FROM prompt_attachments WHERE ${setup}
         AND prompt_id IN (SELECT id FROM prompts WHERE deleted_at IS NULL) ORDER BY created_at, rowid`,
      ),
      personas: all(`SELECT * FROM personas WHERE ${setup}`),
      projects: all(`SELECT * FROM projects WHERE ${setup}`),
      memories: all(`SELECT * FROM memories WHERE ${setup} ORDER BY created_at, rowid`),
    }
  }

  exportBlob(table: BlobTable, id: string): Uint8Array | null {
    const row = this.db.prepare(`SELECT data FROM ${table} WHERE id = ?`).get(id) as { data: Buffer } | undefined
    return row ? new Uint8Array(row.data) : null
  }

  /**
   * What isn't here yet, by ID: new chats, and new messages (with their files, pins and tool runs)
   * in chats that are here, so importing the same export twice adds nothing. A chat you deleted
   * here (waiting for Undo or the purge) comes back, as it would once purged. A project for a
   * folder that has one here, and a memory with the same words, are left out too. Bookmarked chats
   * (`pinned`) go after yours, in their order.
   */
  planImport(rows: ExportRows): ImportPlan {
    const statements = new Map<ExportTable, Database.Statement>()
    const here = (table: ExportTable, id: unknown): boolean => {
      let statement = statements.get(table)
      if (!statement) statements.set(table, (statement = this.db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`)))
      return statement.get(id) !== undefined
    }
    const live = (row: Record<string, unknown>): boolean => typeof row.id === 'string' && row.deleted_at == null
    const plan = Object.fromEntries(EXPORT_TABLES.map((t) => [t, []])) as unknown as ExportRows
    const willBe = Object.fromEntries(EXPORT_TABLES.map((t) => [t, new Set<string>()])) as Record<
      ExportTable,
      Set<string>
    >
    // Each table's live rows not here yet, whose parent (`parent` in `of`) is or will be.
    const add = (table: ExportTable, keep: (row: Record<string, unknown>) => boolean = () => true): void => {
      for (const row of rows[table] ?? []) {
        if (!live(row)) continue
        const id = row.id as string
        if (here(table, id)) willBe[table].add(id)
        else if (keep(row)) {
          plan[table].push(row)
          willBe[table].add(id)
        }
      }
    }
    const under = (column: string, of: ExportTable) => (row: Record<string, unknown>) =>
      willBe[of].has(row[column] as string) || here(of, row[column])

    add('chats')
    const deletedHere = this.db.prepare('SELECT 1 FROM chats WHERE id = ? AND deleted_at IS NOT NULL')
    const revive = (rows.chats ?? [])
      .filter((c) => live(c) && deletedHere.get(c.id) !== undefined)
      .map((c) => c.id as string)
    const top = (this.db.prepare('SELECT MAX(pinned) AS top FROM chats').get() as { top: number | null }).top ?? 0
    const pinned = plan.chats
      .filter((c) => typeof c.pinned === 'number')
      .sort((a, b) => (a.pinned as number) - (b.pinned as number))
    plan.chats = plan.chats.map((c) => (pinned.includes(c) ? { ...c, pinned: top + 1 + pinned.indexOf(c) } : c))
    add('messages', under('chat_id', 'chats'))
    add('attachments', under('message_id', 'messages'))
    add('pins', under('chat_id', 'chats'))
    add('tool_runs', under('chat_id', 'chats'))
    add('prompts')
    add('prompt_attachments', under('prompt_id', 'prompts'))
    add('personas')
    const folders = new Set(
      (this.db.prepare('SELECT folder FROM projects WHERE deleted_at IS NULL').all() as { folder: string }[]).map(
        (p) => p.folder,
      ),
    )
    add('projects', (p) => !folders.has(p.folder as string))
    const facts = new Set(
      (this.db.prepare('SELECT text FROM memories WHERE deleted_at IS NULL').all() as { text: string }[]).map(
        (m) => m.text,
      ),
    )
    add('memories', (m) => !facts.has(m.text as string))

    // A chat here that gets new messages shows the export's newest, as the other Mac did.
    const added = new Set(plan.chats.map((c) => c.id))
    const newChats = new Set([...added, ...revive])
    const withNew = [...new Set(plan.messages.map((m) => m.chat_id as string))]
    const grown = withNew.filter((id) => !newChats.has(id))
    const leaves = withNew
      .filter((id) => !added.has(id))
      .flatMap((chatId) => {
        const leaf = (rows.chats.find((c) => c.id === chatId)?.leaf_id as string | null | undefined) ?? null
        const was = (
          this.db.prepare('SELECT leaf_id FROM chats WHERE id = ?').get(chatId) as { leaf_id: string | null }
        ).leaf_id
        return leaf && leaf !== was && willBe.messages.has(leaf) ? [{ chatId, leaf, was }] : []
      })
    // The summary counts the chats you'd see: not workers' hidden ones (hand_off), which come with theirs.
    const listed = (id: unknown): boolean => !(rows.chats ?? []).find((c) => c.id === id)?.hand_off
    return {
      rows: plan,
      revive,
      leaves,
      summary: {
        chats: plan.chats.filter((c) => !c.hand_off).length + revive.filter(listed).length,
        alreadyHere: (rows.chats ?? []).filter((c) => live(c) && !newChats.has(c.id) && !c.hand_off).length,
        grown: grown.filter(listed).length,
        prompts: plan.prompts.length,
        personas: plan.personas.length,
        projects: plan.projects.length,
        memories: plan.memories.length,
      },
    }
  }

  applyImport(plan: ImportPlan, blob: (table: BlobTable, id: string) => Uint8Array | null): ImportUndo {
    const ids = Object.fromEntries(EXPORT_TABLES.map((t) => [t, []])) as unknown as ImportUndo['ids']
    const revived: ImportUndo['revived'] = []
    this.db.transaction(() => {
      for (const chatId of plan.revive) {
        const at = this.undelete(chatId)
        if (at !== null) revived.push({ chatId, at })
      }
      for (const table of EXPORT_TABLES) {
        // Only the columns this version has: an export from an older one lacks the newer ones,
        // which take their defaults.
        const columns = new Set(this.columns(table))
        for (const row of plan.rows[table]) {
          const values = Object.fromEntries(Object.entries(row).filter(([c]) => columns.has(c) && c !== 'data'))
          if (table === 'attachments' || table === 'prompt_attachments') {
            const data = blob(table, row.id as string)
            // A file missing from the export: its message comes without it.
            if (!data) continue
            values.data = Buffer.from(data)
          }
          const names = Object.keys(values)
          this.db
            .prepare(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map((c) => `@${c}`).join(', ')})`)
            .run(values)
          ids[table].push(row.id as string)
        }
      }
      for (const { chatId, leaf } of plan.leaves) {
        this.db.prepare('UPDATE chats SET leaf_id = ? WHERE id = ?').run(leaf, chatId)
      }
    })()
    const chatIds = [
      ...ids.chats,
      ...revived.map((r) => r.chatId),
      ...plan.rows.messages.map((m) => m.chat_id as string),
    ]
    for (const chatId of new Set(chatIds)) this.changed(chatId)
    return { ids, revived, leaves: plan.leaves.map(({ chatId, was }) => ({ chatId, was })) }
  }

  undoImport(undo: ImportUndo): void {
    const touched = new Set<string>()
    this.db.transaction(() => {
      for (const { chatId, was } of undo.leaves) {
        this.db.prepare('UPDATE chats SET leaf_id = ? WHERE id = ?').run(was, chatId)
        touched.add(chatId)
      }
      // What you've sent since under an imported message goes with it, as it would be left
      // hanging from nothing.
      const messages = (
        this.db
          .prepare(
            `WITH RECURSIVE below(id) AS (
               SELECT value FROM json_each(?) UNION SELECT m.id FROM messages m JOIN below ON m.parent_id = below.id
             ) SELECT id FROM below`,
          )
          .all(JSON.stringify(undo.ids.messages)) as { id: string }[]
      ).map((m) => m.id)
      for (const table of [...EXPORT_TABLES].reverse()) {
        for (const id of table === 'messages' ? messages : undo.ids[table]) {
          if (table === 'chats') {
            // With anything added to it since.
            this.eraseChat(id)
            touched.add(id)
            continue
          }
          if (table === 'prompts') this.db.prepare('DELETE FROM prompt_attachments WHERE prompt_id = ?').run(id)
          if (table === 'messages') {
            const owner = this.db.prepare('SELECT chat_id FROM messages WHERE id = ?').get(id) as
              { chat_id: string } | undefined
            if (owner) touched.add(owner.chat_id)
            this.db.prepare('DELETE FROM attachments WHERE message_id = ?').run(id)
            this.db.prepare('DELETE FROM tool_runs WHERE message_id = ?').run(id)
          }
          this.db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id)
        }
      }
      for (const { chatId, at } of undo.revived) {
        this.markDeleted(chatId, at)
        touched.add(chatId)
      }
      // A chat whose branch on screen ended in what went shows its newest again.
      for (const chatId of touched) {
        this.db
          .prepare(
            `UPDATE chats SET leaf_id = NULL WHERE id = ? AND leaf_id IS NOT NULL
             AND leaf_id NOT IN (SELECT id FROM messages)`,
          )
          .run(chatId)
      }
    })()
    for (const chatId of touched) this.changed(chatId)
  }

  async restoreChat(id: string): Promise<void> {
    if (this.db.transaction(() => this.undelete(id))() !== null) this.changed(id)
  }

  /** Brings a deleted chat back, with what went with it. Returns when it was deleted, or null if it wasn't. */
  private undelete(id: string): number | null {
    const row = this.db.prepare('SELECT deleted_at FROM chats WHERE id = ?').get(id) as
      { deleted_at: number | null } | undefined
    if (!row?.deleted_at) return null
    // Only what went with the chat: messages removed earlier (edits, regenerates) share no timestamp.
    const params = { id, at: row.deleted_at, now: this.now() }
    this.db
      .prepare(
        `UPDATE attachments SET deleted_at = NULL, updated_at = @now
         WHERE deleted_at = @at AND message_id IN (SELECT id FROM messages WHERE chat_id = @id)`,
      )
      .run(params)
    this.db
      .prepare('UPDATE messages SET deleted_at = NULL, updated_at = @now WHERE chat_id = @id AND deleted_at = @at')
      .run(params)
    this.db.prepare('UPDATE chats SET deleted_at = NULL, updated_at = @now WHERE id = @id').run(params)
    // Its workers, if they went with it.
    for (const worker of this.workersOf(id)) {
      const at = this.db.prepare('SELECT deleted_at FROM chats WHERE id = ?').pluck().get(worker) as number | null
      if (at === row.deleted_at) this.undelete(worker)
    }
    return row.deleted_at
  }

  /**
   * The branch on screen: from the first message to the chat's leaf, following each message's
   * parent. A message with siblings (an edit of it, say) says which of them it is.
   */
  async listMessages(chatId: string, { compared = false }: { compared?: boolean } = {}): Promise<Message[]> {
    const all = this.db
      .prepare('SELECT * FROM messages WHERE chat_id = ? AND deleted_at IS NULL ORDER BY position')
      .all(chatId) as MessageRow[]
    const tree = new MessageTree(all)
    const path = tree.path(tree.live(this.leafOf(chatId)) ?? all.at(-1)?.id)
    // For the screen, a reply side by side with another has that one right after it.
    const ids = compared
      ? path.flatMap((id) => {
          const other = tree.live(tree.row(id)!.compared_with)
          return other && !path.includes(other) ? [id, other] : [id]
        })
      : path
    const rows = ids.map((id) => tree.row(id)!)
    const attachments = this.db
      .prepare(
        `SELECT a.id, a.message_id, a.kind, a.name, a.media_type, a.size, a.pdf, a.document, a.audio, a.page, a.chat, a.skill,
           a.send_whole, a.bookmarked_at, a.extracted_text IS NOT NULL AS has_text FROM attachments a
         JOIN messages m ON m.id = a.message_id
         WHERE m.chat_id = ? AND a.deleted_at IS NULL ORDER BY a.created_at, a.rowid`,
      )
      .all(chatId) as AttachmentRow[]
    return rows.map((row) => ({
      ...toMessage(row, attachments.filter((a) => a.message_id === row.id).map(toAttachment)),
      branch: tree.branch(row.id),
    }))
  }

  private leafOf(chatId: string): string | null {
    const row = this.db.prepare('SELECT leaf_id FROM chats WHERE id = ?').get(chatId) as
      { leaf_id: string | null } | undefined
    return row?.leaf_id ?? null
  }

  /** The last message of the branch on screen, which a new message follows. */
  private currentLeaf(chatId: string): string | null {
    const rows = this.db
      .prepare('SELECT * FROM messages WHERE chat_id = ? AND deleted_at IS NULL ORDER BY position')
      .all(chatId) as MessageRow[]
    return new MessageTree(rows).live(this.leafOf(chatId)) ?? rows.at(-1)?.id ?? null
  }

  async siblingsOf(messageId: string): Promise<string[]> {
    const { chat_id } = this.db.prepare('SELECT chat_id FROM messages WHERE id = ?').get(messageId) as {
      chat_id: string
    }
    const rows = this.db
      .prepare('SELECT * FROM messages WHERE chat_id = ? AND deleted_at IS NULL ORDER BY position')
      .all(chat_id) as MessageRow[]
    return new MessageTree(rows).siblings(messageId)
  }

  async showBranch(chatId: string, messageId: string): Promise<void> {
    const rows = this.db
      .prepare('SELECT * FROM messages WHERE chat_id = ? AND deleted_at IS NULL ORDER BY position')
      .all(chatId) as MessageRow[]
    const leaf = new MessageTree(rows).latestUnder(messageId)
    this.db.prepare('UPDATE chats SET leaf_id = ? WHERE id = ?').run(leaf, chatId)
    this.changed(chatId)
  }

  async compare(a: string, b: string): Promise<void> {
    this.db.transaction(() => {
      const pair = this.db.prepare('UPDATE messages SET compared_with = ? WHERE id = ?')
      pair.run(b, a)
      pair.run(a, b)
    })()
  }

  async settleComparison(messageId: string): Promise<void> {
    this.db
      .prepare('UPDATE messages SET compared_with = NULL WHERE id = @id OR compared_with = @id')
      .run({ id: messageId })
  }

  async setLeaf(chatId: string, messageId: string | null): Promise<void> {
    this.db.prepare('UPDATE chats SET leaf_id = ? WHERE id = ?').run(messageId, chatId)
    this.changed(chatId)
  }

  private getMessage(id: string): Message {
    const row = this.db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as MessageRow | undefined
    if (!row) throw new Error(`No message ${id}`)
    const attachments = this.db
      .prepare(
        `SELECT id, message_id, kind, name, media_type, size, pdf, document, audio, page, chat, skill,
           send_whole, bookmarked_at, extracted_text IS NOT NULL AS has_text
         FROM attachments WHERE message_id = ? AND deleted_at IS NULL ORDER BY created_at, rowid`,
      )
      .all(id) as AttachmentRow[]
    // With its versions counted, as listMessages has it: the UI swaps in the message an event
    // carries, so without this a new reply's ‹ › would go until the chat reloaded.
    const rows = this.db
      .prepare('SELECT * FROM messages WHERE chat_id = ? AND deleted_at IS NULL ORDER BY position')
      .all(row.chat_id) as MessageRow[]
    const branch = row.deleted_at === null ? new MessageTree(rows).branch(id) : null
    return { ...toMessage(row, attachments.map(toAttachment)), branch }
  }

  async addMessage(input: NewMessage): Promise<Message> {
    const now = this.now()
    const id = randomUUID()
    this.db.transaction(() => {
      let position: number
      let parentId: string | null
      if (input.before) {
        // Make room: everything from `before` on moves down one, and `before` now follows this one.
        const before = this.db
          .prepare('SELECT position, parent_id FROM messages WHERE id = ? AND chat_id = ?')
          .get(input.before, input.chatId) as { position: number; parent_id: string | null } | undefined
        if (!before) throw new Error(`No message ${input.before}`)
        this.db
          .prepare('UPDATE messages SET position = position + 1 WHERE chat_id = ? AND position >= ?')
          .run(input.chatId, before.position)
        this.db.prepare('UPDATE messages SET parent_id = ? WHERE id = ?').run(id, input.before)
        position = before.position
        parentId = before.parent_id
      } else {
        position = (
          this.db
            .prepare('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM messages WHERE chat_id = ?')
            .get(input.chatId) as { next: number }
        ).next
        // It follows the branch on screen, or starts a branch beside a message (an edit).
        parentId = input.parentId !== undefined ? input.parentId : this.currentLeaf(input.chatId)
        this.db.prepare('UPDATE chats SET leaf_id = ? WHERE id = ?').run(id, input.chatId)
      }
      this.db
        .prepare(
          `INSERT INTO messages (id, chat_id, parent_id, position, role, parts, content, provider_id, model_id, status, usage, format, folder, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.chatId,
          parentId,
          position,
          input.role,
          JSON.stringify(input.parts),
          searchText(input.role, input.parts),
          input.model?.providerId ?? null,
          input.model?.modelId ?? null,
          input.status ?? 'complete',
          input.usage ? JSON.stringify(input.usage) : null,
          input.format ? JSON.stringify(input.format) : null,
          // Each message keeps the folder the chat had when it was written (8.1), as `cd` would.
          input.folder !== undefined
            ? input.folder
            : ((this.db.prepare('SELECT folder FROM chats WHERE id = ?').get(input.chatId) as ChatFolder | undefined)
                ?.folder ?? null),
          now,
          now,
        )
      for (const a of input.attachments ?? []) this.insertAttachment(id, a, now)
      if (input.attachmentsFrom) {
        // A part naming a copied attachment (a made picture's card, 14.6) names the copy, this
        // message's own: a fork's picture shows once, and can be changed in the fork (Review 2).
        const copied = this.copyAttachments(input.attachmentsFrom, id, now)
        const parts = JSON.stringify(input.parts)
        const renamed = [...copied].reduce((json, [from, to]) => json.replaceAll(from, to), parts)
        if (renamed !== parts) this.db.prepare('UPDATE messages SET parts = ? WHERE id = ?').run(renamed, id)
      }
      this.db.prepare('UPDATE chats SET updated_at = ? WHERE id = ?').run(now, input.chatId)
      this.markChangedFiles(input.chatId, input.parts)
    })()
    this.changed(input.chatId)
    return this.getMessage(id)
  }

  async updateMessage(id: string, patch: MessagePatch): Promise<Message> {
    const current = this.getMessage(id)
    const parts = patch.parts ?? current.parts
    const usage = patch.usage === undefined ? current.usage : patch.usage
    const errorAction = patch.errorAction === undefined ? current.errorAction : patch.errorAction
    const reasoning = patch.reasoning === undefined ? current.reasoning : patch.reasoning
    const format = patch.format === undefined ? current.format : patch.format
    this.db
      .prepare(
        'UPDATE messages SET parts = ?, content = ?, status = ?, error = ?, error_action = ?, usage = ?, finish_reason = ?, reasoning = ?, format = ?, updated_at = ? WHERE id = ?',
      )
      .run(
        JSON.stringify(parts),
        searchText(current.role, parts),
        patch.status ?? current.status,
        patch.error === undefined ? current.error : patch.error,
        errorAction ? JSON.stringify(errorAction) : null,
        usage ? JSON.stringify(usage) : null,
        patch.finishReason === undefined ? current.finishReason : patch.finishReason,
        reasoning ? JSON.stringify(reasoning) : null,
        format ? JSON.stringify(format) : null,
        this.now(),
        id,
      )
    this.markChangedFiles(current.chatId, parts)
    this.changed(current.chatId)
    return this.getMessage(id)
  }

  /** Marks the chat as one where files changed (12.19), once a reply with a changes part is saved. */
  private markChangedFiles(chatId: string, parts: MessagePart[]): void {
    if (parts.some((p) => p.type === 'changes')) {
      this.db.prepare('UPDATE chats SET changed_files = 1 WHERE id = ? AND changed_files = 0').run(chatId)
    }
  }

  /**
   * A message's attachments, copied to another (an edit of it, or a fork's copy), so each has its
   * own. Returns each one's ID with its copy's.
   */
  private copyAttachments(fromId: string, toId: string, now: number): Map<string, string> {
    const ids = this.db
      .prepare('SELECT id FROM attachments WHERE message_id = ? AND deleted_at IS NULL ORDER BY created_at, rowid')
      .all(fromId) as { id: string }[]
    const copy = this.db.prepare(
      `INSERT INTO attachments
         (id, message_id, kind, name, media_type, size, data, pdf, document, audio, page, chat, skill,
          extracted_text, created_at, updated_at)
       SELECT ?, ?, kind, name, media_type, size, data, pdf, document, audio, page, chat, skill, extracted_text, ?, ?
       FROM attachments WHERE id = ?`,
    )
    const copies = new Map<string, string>()
    for (const { id } of ids) {
      const copyId = randomUUID()
      copy.run(copyId, toId, now, now, id)
      copies.set(id, copyId)
    }
    return copies
  }

  /** Removes `messageId` and everything after it on its branch. Other branches stay. */
  async deleteMessagesFrom(chatId: string, messageId: string): Promise<void> {
    const now = this.now()
    const subtree = `WITH RECURSIVE below(id) AS (
        SELECT @messageId UNION ALL SELECT m.id FROM messages m JOIN below ON m.parent_id = below.id
      ) SELECT id FROM below`
    const params = { now, chatId, messageId }
    this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE attachments SET deleted_at = @now, updated_at = @now
           WHERE deleted_at IS NULL AND message_id IN (${subtree})`,
        )
        .run(params)
      this.db
        .prepare(
          `UPDATE messages SET deleted_at = @now, updated_at = @now
           WHERE deleted_at IS NULL AND chat_id = @chatId AND id IN (${subtree})`,
        )
        .run(params)
      // The branch on screen now ends where the removed part began.
      this.db
        .prepare('UPDATE chats SET leaf_id = (SELECT parent_id FROM messages WHERE id = @messageId) WHERE id = @chatId')
        .run(params)
    })()
    this.changed(chatId)
  }

  async deleteVersion(chatId: string, messageId: string): Promise<DeletedVersion> {
    const now = this.now()
    const rows = this.db
      .prepare('SELECT * FROM messages WHERE chat_id = ? AND deleted_at IS NULL ORDER BY position')
      .all(chatId) as MessageRow[]
    const siblings = new MessageTree(rows).siblings(messageId)
    const at = siblings.indexOf(messageId)
    if (at < 0 || siblings.length < 2) throw new Error('That message has no other version to show instead.')
    const next = siblings[at - 1] ?? siblings[at + 1]!
    const messageIds = (
      this.db
        .prepare(
          // Only what's still there: a reply Retry replaced earlier isn't one of "N messages below it".
          `WITH RECURSIVE below(id) AS (
             SELECT @messageId UNION ALL
             SELECT m.id FROM messages m JOIN below ON m.parent_id = below.id WHERE m.deleted_at IS NULL
           ) SELECT id FROM below`,
        )
        .all({ messageId }) as { id: string }[]
    ).map((r) => r.id)
    this.db.transaction(() => {
      const ids = JSON.stringify(messageIds)
      this.db
        .prepare(
          `UPDATE attachments SET deleted_at = ?, updated_at = ?
           WHERE deleted_at IS NULL AND message_id IN (SELECT value FROM json_each(?))`,
        )
        .run(now, now, ids)
      this.db
        .prepare(
          `UPDATE messages SET deleted_at = ?, updated_at = ?
           WHERE deleted_at IS NULL AND chat_id = ? AND id IN (SELECT value FROM json_each(?))`,
        )
        .run(now, now, chatId, ids)
    })()
    await this.showBranch(chatId, next)
    return { messageId, messageIds, deletedAt: now }
  }

  async restoreVersion(chatId: string, deleted: DeletedVersion): Promise<void> {
    const ids = JSON.stringify(deleted.messageIds)
    const now = this.now()
    this.db.transaction(() => {
      // Only what deleteVersion removed: anything deleted before it stays deleted.
      this.db
        .prepare(
          `UPDATE attachments SET deleted_at = NULL, updated_at = ?
           WHERE deleted_at = ? AND message_id IN (SELECT value FROM json_each(?))`,
        )
        .run(now, deleted.deletedAt, ids)
      this.db
        .prepare(
          `UPDATE messages SET deleted_at = NULL, updated_at = ?
           WHERE deleted_at = ? AND chat_id = ? AND id IN (SELECT value FROM json_each(?))`,
        )
        .run(now, deleted.deletedAt, chatId, ids)
    })()
    await this.showBranch(chatId, deleted.messageId)
  }

  async setPdfAsText(attachmentId: string, asText: boolean): Promise<{ chatId: string; messageId: string } | null> {
    const row = this.db
      .prepare(
        `SELECT a.pdf, a.message_id, m.chat_id FROM attachments a JOIN messages m ON m.id = a.message_id
         WHERE a.id = ? AND a.kind = 'pdf' AND a.deleted_at IS NULL`,
      )
      .get(attachmentId) as { pdf: string | null; message_id: string; chat_id: string } | undefined
    if (!row?.pdf) return null
    const pdf = { ...(JSON.parse(row.pdf) as NonNullable<AttachmentMeta['pdf']>), asText }
    this.db
      .prepare('UPDATE attachments SET pdf = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(pdf), this.now(), attachmentId)
    this.changed(row.chat_id)
    return { chatId: row.chat_id, messageId: row.message_id }
  }

  /** Saves one attachment of `messageId`. Resolves to its new ID. */
  private insertAttachment(messageId: string, a: NewAttachment, now: number): string {
    const id = randomUUID()
    this.db
      .prepare(
        `INSERT INTO attachments
           (id, message_id, kind, name, media_type, size, data, pdf, document, audio, page, chat, skill,
            extracted_text, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        messageId,
        a.kind,
        a.name,
        a.mediaType,
        a.data.byteLength,
        Buffer.from(a.data),
        a.pdf ? JSON.stringify({ ...a.pdf, asText: !!a.asText }) : null,
        a.document ? JSON.stringify({ ...a.document, ...(a.noPictures && { noPictures: true }) }) : null,
        a.audio ? JSON.stringify(audioMeta(a.audio)) : null,
        a.page ? JSON.stringify(a.page) : null,
        a.chat ? JSON.stringify(a.chat) : null,
        a.skill ? JSON.stringify(a.skill) : null,
        a.text ?? null,
        now,
        now,
      )
    return id
  }

  async addAttachment(messageId: string, attachment: NewAttachment): Promise<string> {
    const row = this.db.prepare('SELECT chat_id FROM messages WHERE id = ? AND deleted_at IS NULL').get(messageId) as
      { chat_id: string } | undefined
    if (!row) throw new Error('That reply is gone, so the picture couldn’t be kept with it.')
    const id = this.insertAttachment(messageId, attachment, this.now())
    this.changed(row.chat_id)
    return id
  }

  async attachmentOwner(
    attachmentId: string,
  ): Promise<{ chatId: string; messageId: string; kind: AttachmentKind } | null> {
    const row = this.db
      .prepare(
        `SELECT a.kind, a.message_id, m.chat_id FROM attachments a JOIN messages m ON m.id = a.message_id
         WHERE a.id = ? AND a.deleted_at IS NULL`,
      )
      .get(attachmentId) as { kind: AttachmentKind; message_id: string; chat_id: string } | undefined
    return row ? { chatId: row.chat_id, messageId: row.message_id, kind: row.kind } : null
  }

  async setAttachmentText(attachmentId: string, text: string): Promise<void> {
    const owner = await this.attachmentOwner(attachmentId)
    if (!owner) return
    this.db
      .prepare('UPDATE attachments SET extracted_text = ?, updated_at = ? WHERE id = ?')
      .run(text, this.now(), attachmentId)
    this.changed(owner.chatId)
  }

  async setPdfText(attachmentId: string, text: string, info: PdfInfo): Promise<void> {
    const row = this.db
      .prepare(
        `SELECT a.pdf, m.chat_id FROM attachments a JOIN messages m ON m.id = a.message_id
         WHERE a.id = ? AND a.kind = 'pdf' AND a.deleted_at IS NULL`,
      )
      .get(attachmentId) as { pdf: string | null; chat_id: string } | undefined
    if (!row) return
    // Whether it goes as text is yours, so it's kept.
    const asText = row.pdf ? !!(JSON.parse(row.pdf) as { asText?: boolean }).asText : false
    this.db
      .prepare('UPDATE attachments SET pdf = ?, extracted_text = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify({ ...info, asText }), text, this.now(), attachmentId)
    this.changed(row.chat_id)
  }

  async setDocumentText(attachmentId: string, text: string, info: DocumentInfo): Promise<void> {
    const row = this.db
      .prepare(
        `SELECT a.document, m.chat_id FROM attachments a JOIN messages m ON m.id = a.message_id
         WHERE a.id = ? AND a.kind = 'document' AND a.deleted_at IS NULL`,
      )
      .get(attachmentId) as { document: string | null; chat_id: string } | undefined
    if (!row) return
    // Whether its pictures go is yours, so it's kept.
    const off = row.document ? !!(JSON.parse(row.document) as { noPictures?: boolean }).noPictures : false
    this.db
      .prepare('UPDATE attachments SET document = ?, extracted_text = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify({ ...info, ...(off && { noPictures: true }) }), text, this.now(), attachmentId)
    this.changed(row.chat_id)
  }

  async setDocumentPictures(
    attachmentId: string,
    send: boolean,
  ): Promise<{ chatId: string; messageId: string } | null> {
    const row = this.db
      .prepare(
        `SELECT a.document, a.message_id, m.chat_id FROM attachments a JOIN messages m ON m.id = a.message_id
         WHERE a.id = ? AND a.kind = 'document' AND a.deleted_at IS NULL`,
      )
      .get(attachmentId) as { document: string | null; message_id: string; chat_id: string } | undefined
    if (!row?.document) return null
    const info = JSON.parse(row.document) as NonNullable<AttachmentMeta['document']>
    if (send) delete info.noPictures
    else info.noPictures = true
    this.db
      .prepare('UPDATE attachments SET document = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(info), this.now(), attachmentId)
    this.changed(row.chat_id)
    return { chatId: row.chat_id, messageId: row.message_id }
  }

  async setSendWhole(attachmentId: string, whole: boolean): Promise<{ chatId: string; messageId: string } | null> {
    const owner = await this.attachmentOwner(attachmentId)
    if (!owner) return null
    this.db
      .prepare('UPDATE attachments SET send_whole = ?, updated_at = ? WHERE id = ?')
      .run(whole ? 1 : 0, this.now(), attachmentId)
    this.changed(owner.chatId)
    return { chatId: owner.chatId, messageId: owner.messageId }
  }

  async setBookmark(target: BookmarkTarget, on: boolean): Promise<{ chatId: string } | null> {
    const owner =
      target.kind === 'image'
        ? await this.attachmentOwner(target.id)
        : (this.db
            .prepare('SELECT chat_id AS chatId FROM messages WHERE id = ? AND deleted_at IS NULL')
            .get(target.id) as { chatId: string } | undefined)
    if (!owner) return null
    const table = target.kind === 'image' ? 'attachments' : 'messages'
    // Not updated_at: a bookmark isn't an edit, and the message's time shouldn't move.
    this.db.prepare(`UPDATE ${table} SET bookmarked_at = ? WHERE id = ?`).run(on ? this.now() : null, target.id)
    this.changed(owner.chatId)
    return { chatId: owner.chatId }
  }

  async listBookmarks(): Promise<Bookmark[]> {
    type Row = {
      id: string
      message_id: string
      chat_id: string
      role: Message['role']
      text: string
      at: number
      title: string
      archived: number
    }
    const live = 'm.deleted_at IS NULL AND c.deleted_at IS NULL'
    const messages = this.db
      .prepare(
        `SELECT m.id, m.id AS message_id, m.chat_id, m.role, m.parts AS text, m.bookmarked_at AS at, c.title,
           c.archived_at IS NOT NULL AS archived
         FROM messages m JOIN chats c ON c.id = m.chat_id WHERE m.bookmarked_at IS NOT NULL AND ${live}`,
      )
      .all() as Row[]
    const images = this.db
      .prepare(
        `SELECT a.id, m.id AS message_id, m.chat_id, m.role, a.name AS text, a.bookmarked_at AS at, c.title,
           c.archived_at IS NOT NULL AS archived
         FROM attachments a JOIN messages m ON m.id = a.message_id JOIN chats c ON c.id = m.chat_id
         WHERE a.bookmarked_at IS NOT NULL AND a.deleted_at IS NULL AND ${live}`,
      )
      .all() as Row[]
    const bookmark = (kind: BookmarkTarget['kind'], row: Row): Bookmark => ({
      target: { kind, id: row.id },
      chatId: row.chat_id,
      chatTitle: row.title,
      messageId: row.message_id,
      role: row.role,
      text:
        kind === 'image'
          ? row.text
          : messageText({ parts: JSON.parse(row.text) as MessagePart[] })
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 200),
      bookmarkedAt: row.at,
      archived: row.archived === 1,
    })
    return [...messages.map((r) => bookmark('message', r)), ...images.map((r) => bookmark('image', r))].sort(
      (a, b) => b.bookmarkedAt - a.bookmarkedAt,
    )
  }

  async getAttachmentData(
    id: string,
  ): Promise<{ kind: AttachmentKind; mediaType: string; data: Uint8Array; text: string | null } | null> {
    const row = this.db
      .prepare(
        `SELECT kind, media_type, data, extracted_text FROM attachments WHERE id = @id AND deleted_at IS NULL
         UNION ALL SELECT kind, media_type, data, extracted_text FROM prompt_attachments WHERE id = @id AND deleted_at IS NULL`,
      )
      .get({ id }) as
      { kind: AttachmentKind; media_type: string; data: Buffer; extracted_text: string | null } | undefined
    return row
      ? { kind: row.kind, mediaType: row.media_type, data: new Uint8Array(row.data), text: row.extracted_text }
      : null
  }

  async search(query: string): Promise<SearchResult[]> {
    // Filters (11.3) narrow each query in SQL, so its limit counts only chats that pass them.
    const { text, filters } = parseSearch(query, this.now())
    const only = this.filterSql(filters)
    const fts = toFtsQuery(text)
    if (!fts) {
      if (!only.sql) return []
      // Filters alone list the chats that pass them, active ones first, newest first.
      const rows = this.db
        .prepare(
          `SELECT ${CHAT_COLUMNS} FROM chats WHERE deleted_at IS NULL AND hand_off IS NULL${only.sql}
           ORDER BY archived_at IS NOT NULL, last_active_at DESC LIMIT 200`,
        )
        .all(...only.params) as ChatRow[]
      return rows.map((row) => ({
        chatId: row.id,
        title: row.title,
        snippet: null,
        messageId: null,
        lastActiveAt: row.last_active_at,
        archived: row.archived_at !== null,
      }))
    }
    const titleMatches = this.db
      .prepare(
        `SELECT ${CHAT_COLUMNS} FROM chats
         WHERE deleted_at IS NULL AND hand_off IS NULL AND title LIKE ? ESCAPE '\\'${only.sql}
         ORDER BY archived_at IS NOT NULL, last_active_at DESC LIMIT 20`,
      )
      .all(`%${text.trim().replace(/[\\%_]/g, '\\$&')}%`, ...only.params) as ChatRow[]
    // The best 50 messages by rank, active chats' before archived ones'. A message's deleted_at comes
    // after its text, so deleted ones are a list made once from their index rather than read off
    // each match.
    type Match = ChatRow & { snippet: string; message_id: string }
    const matches = `SELECT ${CHAT_COLUMNS}, m.id AS message_id, snippet(messages_fts, 0, '[[', ']]', '…', 12) AS snippet
      FROM messages_fts
      JOIN messages m ON m.rowid = messages_fts.rowid
      JOIN chats ON chats.id = m.chat_id
      WHERE messages_fts MATCH ? AND m.rowid NOT IN (SELECT rowid FROM messages WHERE deleted_at IS NOT NULL)
        AND chats.deleted_at IS NULL AND chats.hand_off IS NULL`
    let messageMatches: Match[]
    if (only.sql) {
      // With filters, one query. Walking the matches in rank order and stopping at 50 (below) is
      // slower when the filters pass few of them: it walks them all, and out of the file's order.
      messageMatches = this.db
        .prepare(`${matches}${only.sql} ORDER BY chats.archived_at IS NOT NULL, rank LIMIT 50`)
        .all(fts, ...only.params) as Match[]
    } else {
      // Without filters, as two queries ordered by rank alone, active chats' then archived ones':
      // FTS5 hands matches over best first and SQLite stops at the limit, where ordering by archived
      // and then rank had to join, snippet and sort every match first.
      const chats = this.db
        .prepare(
          `SELECT COUNT(*) FILTER (WHERE archived_at IS NULL) AS active,
             COUNT(*) FILTER (WHERE archived_at IS NOT NULL) AS archived
           FROM chats WHERE deleted_at IS NULL`,
        )
        .get() as { active: number; archived: number }
      // With most chats archived, the active query passes over most matches to find 50, and reading
      // each one's message and chat to see made it slower than one query. So it's handed a list of
      // which messages are active ones, from the index on chat_id: the active chats' messages, or
      // those of the others when they're fewer. `+` keeps SQLite from giving FTS5 the list as rowids
      // to look up one at a time.
      const inActiveChat =
        chats.active <= chats.archived
          ? `+messages_fts.rowid IN (SELECT rowid FROM messages WHERE chat_id IN
               (SELECT id FROM chats WHERE archived_at IS NULL AND deleted_at IS NULL))`
          : `+messages_fts.rowid NOT IN (SELECT rowid FROM messages WHERE chat_id IN
               (SELECT id FROM chats WHERE archived_at IS NOT NULL OR deleted_at IS NOT NULL))`
      const best = (where: string, limit: number): Match[] =>
        this.db.prepare(`${matches} AND ${where} ORDER BY rank LIMIT ?`).all(fts, limit) as Match[]
      const active = chats.active ? best(`${inActiveChat} AND chats.archived_at IS NULL`, 50) : []
      // Fewer than 50 active matches: at most those few come before the archived ones it wants.
      messageMatches =
        active.length < 50 && chats.archived
          ? [...active, ...best('chats.archived_at IS NOT NULL', 50 - active.length)]
          : active
    }

    // Archived chats come after active ones in each query, so they can't push those past the limit.
    // One result per chat; a title match wins over a message match.
    const results = new Map<string, SearchResult>()
    for (const row of titleMatches) {
      results.set(row.id, {
        chatId: row.id,
        title: row.title,
        snippet: null,
        messageId: null,
        lastActiveAt: row.last_active_at,
        archived: row.archived_at !== null,
      })
    }
    for (const row of messageMatches) {
      if (!results.has(row.id)) {
        results.set(row.id, {
          chatId: row.id,
          title: row.title,
          snippet: row.snippet,
          messageId: row.message_id,
          lastActiveAt: row.last_active_at,
          archived: row.archived_at !== null,
        })
      }
    }
    // Active chats first, each part keeping its order: title matches, then by rank.
    return [...results.values()].sort((a, b) => Number(a.archived) - Number(b.archived))
  }

  /**
   * Search filters (11.3) as conditions on `chats`, each starting " AND", with their values. A
   * model is any reply's, by a word of its ID or provider; an attachment any message's.
   */
  private filterSql(f: SearchFilters): { sql: string; params: (string | number)[] } {
    const sql: string[] = []
    const params: (string | number)[] = []
    for (const word of f.models) {
      sql.push(`EXISTS (SELECT 1 FROM messages fm WHERE fm.chat_id = chats.id AND fm.deleted_at IS NULL
        AND fm.role = 'assistant' AND (lower(fm.model_id) LIKE ? ESCAPE '\\' OR lower(fm.provider_id) LIKE ? ESCAPE '\\'))`)
      const like = `%${word.replace(/[\\%_]/g, '\\$&')}%`
      params.push(like, like)
    }
    for (const kind of f.has) {
      if (kind === 'change') {
        sql.push('chats.changed_files = 1')
        continue
      }
      const kinds = HAS_KINDS[kind]
      sql.push(`EXISTS (SELECT 1 FROM attachments fa JOIN messages fm ON fm.id = fa.message_id
        WHERE fm.chat_id = chats.id AND fm.deleted_at IS NULL AND fa.deleted_at IS NULL
        AND fa.kind IN (${kinds.map(() => '?').join(', ')}))`)
      params.push(...kinds)
    }
    for (const tag of f.tags) {
      sql.push(`EXISTS (SELECT 1 FROM json_each(chats.tags) WHERE same_tag(json_each.value, ?))`)
      params.push(tag)
    }
    if (f.after !== null) {
      sql.push('last_active_at >= ?')
      params.push(f.after)
    }
    if (f.before !== null) {
      sql.push('last_active_at < ?')
      params.push(f.before)
    }
    return { sql: sql.map((c) => ` AND ${c}`).join(''), params }
  }

  async linkedFrom(chatId: string): Promise<{ id: string; title: string }[]> {
    return this.db
      .prepare(
        `SELECT chats.id, chats.title, MAX(m.created_at) AS at FROM attachments a
         JOIN messages m ON m.id = a.message_id
         JOIN chats ON chats.id = m.chat_id
         WHERE a.kind = 'chat' AND json_extract(a.chat, '$.chatId') = ? AND chats.id != ?
           AND a.deleted_at IS NULL AND m.deleted_at IS NULL AND chats.deleted_at IS NULL
         GROUP BY chats.id ORDER BY at DESC`,
      )
      .all(chatId, chatId)
      .map((row) => {
        const { id, title } = row as { id: string; title: string }
        return { id, title }
      })
  }

  async listSentTexts(limit: number): Promise<string[]> {
    if (limit === 0) return []
    // `content` is the message's text; one sent with only attachments has none. Each text once, at
    // its newest: walking back from the newest message stops once there are `limit`, where grouping
    // every message by its text read them all. CROSS JOIN keeps SQLite walking messages, not chats.
    const rows = this.db
      .prepare(
        `SELECT m.content FROM messages m CROSS JOIN chats ON chats.id = m.chat_id
         WHERE m.role = 'user' AND m.content != '' AND m.deleted_at IS NULL AND chats.deleted_at IS NULL
           AND chats.hand_off IS NULL
         ORDER BY m.rowid DESC`,
      )
      .pluck()
      .iterate() as IterableIterator<string>
    const texts = new Set<string>()
    for (const text of rows) {
      texts.add(text)
      if (texts.size === limit) break
    }
    return [...texts]
  }

  async listPrompts(): Promise<SavedPrompt[]> {
    const rows = this.db
      .prepare('SELECT * FROM prompts WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE, created_at')
      .all() as PromptRow[]
    return this.withAttachments(rows)
  }

  async getPrompt(id: string): Promise<SavedPrompt | null> {
    const row = this.db.prepare('SELECT * FROM prompts WHERE id = ? AND deleted_at IS NULL').get(id) as
      PromptRow | undefined
    return row ? this.withAttachments([row])[0]! : null
  }

  /** The prompts with their attachments' details, not their data. */
  private withAttachments(rows: PromptRow[]): SavedPrompt[] {
    if (rows.length === 0) return []
    const attachments = this.db
      .prepare(
        `SELECT id, prompt_id, kind, name, media_type, size, audio, extracted_text IS NOT NULL AS has_text FROM prompt_attachments
         WHERE deleted_at IS NULL AND prompt_id IN (${rows.map(() => '?').join(', ')}) ORDER BY created_at`,
      )
      .all(...rows.map((r) => r.id)) as (Omit<AttachmentRow, 'message_id'> & { prompt_id: string })[]
    return rows.map((row) => toPrompt(row, attachments.filter((a) => a.prompt_id === row.id).map(toAttachment)))
  }

  /** A saved prompt that hasn't been deleted, or an error. */
  private async livePrompt(id: string): Promise<SavedPrompt> {
    const prompt = await this.getPrompt(id)
    if (!prompt) throw new Error('That saved prompt no longer exists.')
    return prompt
  }

  async createPrompt(name: string): Promise<SavedPrompt> {
    const now = this.now()
    const id = randomUUID()
    this.db
      .prepare(`INSERT INTO prompts (id, name, text, created_at, updated_at) VALUES (?, ?, '', ?, ?)`)
      .run(id, name, now, now)
    return this.livePrompt(id)
  }

  async updatePrompt(id: string, patch: SavedPromptPatch): Promise<SavedPrompt> {
    const current = await this.livePrompt(id)
    const model = patch.model === undefined ? current.model : patch.model
    const schedule = patch.schedule === undefined ? current.schedule : patch.schedule
    // A schedule set or changed counts from now, so a time already past today doesn't run at once.
    const scheduledAt = patch.schedule === undefined ? current.scheduledAt : schedule ? this.now() : null
    this.db
      .prepare(
        `UPDATE prompts SET name = ?, text = ?, provider_id = ?, model_id = ?, system_prompt = ?, shape = ?,
           schedule = ?, scheduled_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.name ?? current.name,
        patch.text ?? current.text,
        model?.providerId ?? null,
        model?.modelId ?? null,
        patch.systemPrompt === undefined ? current.systemPrompt : patch.systemPrompt,
        JSON.stringify(patch.shape === undefined ? current.shape : patch.shape),
        schedule ? JSON.stringify(schedule) : null,
        scheduledAt,
        this.now(),
        id,
      )
    return this.livePrompt(id)
  }

  async markScheduled(id: string, at: number): Promise<void> {
    this.db.prepare('UPDATE prompts SET scheduled_at = ? WHERE id = ?').run(at, id)
  }

  async listMemories(): Promise<Memory[]> {
    const rows = this.db
      .prepare('SELECT * FROM memories WHERE deleted_at IS NULL ORDER BY created_at, rowid')
      .all() as MemoryRow[]
    return rows.map(toMemory)
  }

  async addMemory(text: string): Promise<Memory> {
    const now = this.now()
    const id = randomUUID()
    this.db
      .prepare('INSERT INTO memories (id, text, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(id, text, now, now)
    return toMemory(this.db.prepare('SELECT * FROM memories WHERE id = ?').get(id) as MemoryRow)
  }

  async updateMemory(id: string, text: string): Promise<void> {
    this.db
      .prepare('UPDATE memories SET text = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL')
      .run(text, this.now(), id)
  }

  async deleteMemory(id: string): Promise<void> {
    const now = this.now()
    this.db.prepare('UPDATE memories SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id)
  }

  async listPins(chatId: string): Promise<Pin[]> {
    const rows = this.db
      .prepare('SELECT * FROM pins WHERE chat_id = ? AND deleted_at IS NULL ORDER BY created_at, rowid')
      .all(chatId) as PinRow[]
    return rows.map(toPin)
  }

  private livePin(id: string): Pin {
    const row = this.db.prepare('SELECT * FROM pins WHERE id = ? AND deleted_at IS NULL').get(id) as PinRow | undefined
    if (!row) throw new Error('That pin no longer exists.')
    return toPin(row)
  }

  async addPin(chatId: string, pin: Pick<Pin, 'name' | 'text' | 'messageId'>): Promise<Pin> {
    const now = this.now()
    const id = randomUUID()
    this.db
      .prepare(
        'INSERT INTO pins (id, chat_id, name, text, message_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(id, chatId, pin.name, pin.text, pin.messageId, now, now)
    this.changed(chatId)
    return this.livePin(id)
  }

  async updatePin(id: string, patch: PinPatch): Promise<Pin> {
    const current = this.livePin(id)
    this.db
      .prepare('UPDATE pins SET name = ?, text = ?, updated_at = ? WHERE id = ?')
      .run(patch.name ?? current.name, patch.text ?? current.text, this.now(), id)
    this.changed(current.chatId)
    return this.livePin(id)
  }

  async deletePin(id: string): Promise<Pin> {
    const pin = this.livePin(id)
    const now = this.now()
    this.db.prepare('UPDATE pins SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id)
    this.changed(pin.chatId)
    return pin
  }

  async addClipboardEntry(
    entry: {
      signature: string
      kind: 'text' | 'image'
      text?: string
      image?: Uint8Array
      preview: string
      size: number
    },
    keep: { count: number; since: number },
  ): Promise<void> {
    const at = this.now()
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM clipboard_history WHERE signature = ?').run(entry.signature)
      this.db
        .prepare(
          `INSERT INTO clipboard_history (id, signature, kind, text, image, preview, size, at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          randomUUID(),
          entry.signature,
          entry.kind,
          entry.text ?? null,
          entry.image ? Buffer.from(entry.image) : null,
          entry.preview,
          entry.size,
          at,
        )
      this.pruneClipboard(keep)
    })()
  }

  async pruneClipboardHistory(keep: { count: number; since: number }): Promise<void> {
    this.pruneClipboard(keep)
  }

  /** The newest `count`, from `since` on: the rest go. */
  private pruneClipboard(keep: { count: number; since: number }): void {
    this.db
      .prepare(
        `DELETE FROM clipboard_history WHERE at < ? OR id NOT IN
           (SELECT id FROM clipboard_history ORDER BY at DESC, rowid DESC LIMIT ?)`,
      )
      .run(keep.since, keep.count)
  }

  async listClipboardEntries(since: number): Promise<ClipboardEntry[]> {
    return this.db
      .prepare('SELECT id, kind, preview, size, at FROM clipboard_history WHERE at >= ? ORDER BY at DESC, rowid DESC')
      .all(since) as ClipboardEntry[]
  }

  async getClipboardEntry(
    id: string,
  ): Promise<{ kind: 'text' | 'image'; text: string | null; image: Uint8Array | null } | null> {
    const row = this.db.prepare('SELECT kind, text, image FROM clipboard_history WHERE id = ?').get(id) as
      { kind: 'text' | 'image'; text: string | null; image: Buffer | null } | undefined
    return row ? { kind: row.kind, text: row.text, image: row.image ? new Uint8Array(row.image) : null } : null
  }

  async clearClipboardHistory(): Promise<void> {
    this.db.prepare('DELETE FROM clipboard_history').run()
  }

  async listPersonas(): Promise<Persona[]> {
    const rows = this.db
      .prepare('SELECT * FROM personas WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE, created_at')
      .all() as PersonaRow[]
    return rows.map(toPersona)
  }

  private livePersona(id: string): Persona {
    const row = this.db.prepare('SELECT * FROM personas WHERE id = ? AND deleted_at IS NULL').get(id) as
      PersonaRow | undefined
    if (!row) throw new Error('That persona no longer exists.')
    return toPersona(row)
  }

  async createPersona(name: string, systemPrompt: string): Promise<Persona> {
    const now = this.now()
    const id = randomUUID()
    this.db
      .prepare('INSERT INTO personas (id, name, system_prompt, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, name, systemPrompt, now, now)
    return this.livePersona(id)
  }

  async updatePersona(id: string, patch: PersonaPatch): Promise<Persona> {
    const current = this.livePersona(id)
    const model = patch.model === undefined ? current.model : patch.model
    const apps = patch.apps ?? current.apps
    this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE personas SET name = ?, system_prompt = ?, provider_id = ?, model_id = ?, reasoning = ?, apps = ?,
             updated_at = ? WHERE id = ?`,
        )
        .run(
          patch.name ?? current.name,
          patch.systemPrompt ?? current.systemPrompt,
          model?.providerId ?? null,
          model?.modelId ?? null,
          patch.reasoning === undefined ? current.reasoning : patch.reasoning,
          apps.length > 0 ? JSON.stringify(apps) : null,
          this.now(),
          id,
        )
      // An app is one persona's at most (10.2): giving it to this one takes it from the others.
      if (!patch.apps) return
      const taken = new Set(patch.apps.map((a) => a.bundleId))
      const others = this.db
        .prepare('SELECT * FROM personas WHERE id != ? AND deleted_at IS NULL AND apps IS NOT NULL')
        .all(id) as PersonaRow[]
      for (const other of others.map(toPersona)) {
        const kept = other.apps.filter((a) => !taken.has(a.bundleId))
        if (kept.length === other.apps.length) continue
        this.db
          .prepare('UPDATE personas SET apps = ?, updated_at = ? WHERE id = ?')
          .run(kept.length > 0 ? JSON.stringify(kept) : null, this.now(), other.id)
      }
    })()
    return this.livePersona(id)
  }

  /** Chats that took their settings from it keep them; they just stop showing its name. */
  async deletePersona(id: string): Promise<void> {
    const now = this.now()
    this.db.prepare('UPDATE personas SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id)
  }

  async listProjects(): Promise<Project[]> {
    const rows = this.db
      .prepare('SELECT * FROM projects WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE, created_at')
      .all() as ProjectRow[]
    return rows.map(toProject)
  }

  private liveProject(id: string): Project {
    const row = this.db.prepare('SELECT * FROM projects WHERE id = ? AND deleted_at IS NULL').get(id) as
      ProjectRow | undefined
    if (!row) throw new Error('That project no longer exists.')
    return toProject(row)
  }

  async createProject(name: string, folder: string, agentFiles = false): Promise<Project> {
    const now = this.now()
    const id = randomUUID()
    this.db
      .prepare('INSERT INTO projects (id, name, folder, agent_files, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, name, folder, agentFiles ? 1 : 0, now, now)
    return this.liveProject(id)
  }

  async updateProject(id: string, patch: ProjectPatch): Promise<Project> {
    const next = { ...this.liveProject(id), ...patch }
    this.db
      .prepare(
        `UPDATE projects SET name = ?, folder = ?, instructions = ?, notes = ?, agent_files = ?, provider_id = ?,
         model_id = ?, reasoning = ?, persona_id = ?, knowledge = ?, worktrees = ?, updated_at = ? WHERE id = ?`,
      )
      .run(
        next.name,
        next.folder,
        next.instructions,
        JSON.stringify(next.notes),
        next.agentFiles ? 1 : 0,
        next.model?.providerId ?? null,
        next.model?.modelId ?? null,
        next.reasoning,
        next.personaId,
        next.knowledge,
        JSON.stringify(next.worktrees),
        this.now(),
        id,
      )
    return this.liveProject(id)
  }

  /** Its chats keep their folder and settings; they just stop getting its instructions. */
  async deleteProject(id: string): Promise<void> {
    const now = this.now()
    this.db.prepare('UPDATE projects SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id)
  }

  async deletePrompt(id: string): Promise<void> {
    const now = this.now()
    this.db.transaction(() => {
      this.db
        .prepare(
          'UPDATE prompt_attachments SET deleted_at = ?, updated_at = ? WHERE prompt_id = ? AND deleted_at IS NULL',
        )
        .run(now, now, id)
      this.db.prepare('UPDATE prompts SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id)
    })()
  }

  async addPromptAttachment(promptId: string, a: AttachmentInput): Promise<void> {
    await this.livePrompt(promptId)
    const now = this.now()
    this.db
      .prepare(
        `INSERT INTO prompt_attachments
           (id, prompt_id, kind, name, media_type, size, data, audio, extracted_text, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        promptId,
        a.kind,
        a.name,
        a.mediaType,
        a.data.byteLength,
        Buffer.from(a.data),
        a.audio ? JSON.stringify(audioMeta(a.audio)) : null,
        // Audio's transcript, or an image's description for models that can't see (6.37).
        a.audio?.transcript ?? a.description ?? null,
        now,
        now,
      )
  }

  async removePromptAttachment(id: string): Promise<void> {
    const now = this.now()
    this.db.prepare('UPDATE prompt_attachments SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id)
  }

  async setPromptAttachmentText(id: string, text: string): Promise<boolean> {
    const { changes } = this.db
      .prepare('UPDATE prompt_attachments SET extracted_text = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL')
      .run(text, this.now(), id)
    return changes > 0
  }

  async recoverInterrupted(): Promise<void> {
    // Marked as interrupted, so the reply can say pockagent quit rather than that you stopped it (12.23).
    // One the Mac's sleep stopped (12.26) carries on only in the run of the app that stopped it: quit
    // before it woke, it's interrupted too, rather than saying it will carry on. The WHERE is
    // messages_unfinished's, word for word: SQLite only uses a partial index whose WHERE it can match.
    this.db
      .prepare(
        `UPDATE messages SET status = 'stopped', finish_reason = 'interrupted', updated_at = ?
         WHERE status = 'streaming' OR (status = 'stopped' AND finish_reason = 'slept')`,
      )
      .run(this.now())
  }

  async purgeDeleted(keepChatsFor: number | null = null, spare: string[] = []): Promise<void> {
    const now = this.now()
    // Not one you're reading or that's replying: it goes at the first purge after.
    const unused = keepChatsFor === null ? [] : this.unusedChats(now - keepChatsFor).filter((id) => !spare.includes(id))
    if (keepChatsFor !== null) {
      // Chats unused for that long, archived and deleted ones too, go whole.
      for (const id of unused) {
        this.eraseChat(id)
        // So the chat list drops it.
        this.changed(id)
      }
    }
    // Deleted prompts aren't chats, so they keep the usual time.
    const prompts = now - KEEP_DELETED_FOR
    const before = keepChatsFor === null ? prompts : now - KEEP_DELETED_BRIEFLY_FOR
    const gone =
      'SELECT id FROM messages WHERE deleted_at < @before OR chat_id IN (SELECT id FROM chats WHERE deleted_at < @before)'
    // Children first: attachments point at messages, and messages at chats. Deleting a message
    // also takes its text out of the search index (the messages_ad trigger).
    let messages = 0
    let removed = unused.length
    this.db.transaction(() => {
      const run = (sql: string, params: Record<string, number>): number => {
        const { changes } = this.db.prepare(sql).run(params)
        removed += changes
        return changes
      }
      run(`DELETE FROM attachments WHERE deleted_at < @before OR message_id IN (${gone})`, { before })
      messages = run(`DELETE FROM messages WHERE id IN (${gone})`, { before })
      // A chat's tool log goes with it (9.3).
      run('DELETE FROM tool_runs WHERE chat_id IN (SELECT id FROM chats WHERE deleted_at < @before)', { before })
      run('DELETE FROM chats WHERE deleted_at < @before', { before })
      const gonePrompts = 'SELECT id FROM prompts WHERE deleted_at < @prompts'
      run(`DELETE FROM prompt_attachments WHERE deleted_at < @prompts OR prompt_id IN (${gonePrompts})`, { prompts })
      run('DELETE FROM prompts WHERE deleted_at < @prompts', { prompts })
      // Nothing points at a project (a chat is in one by its folder), so a deleted one can go too.
      run('DELETE FROM projects WHERE deleted_at < @prompts', { prompts })
    })()
    if (removed === 0) return
    // The search index only marks text deleted, keeping its words in the file until its parts are
    // merged. Merging them now means nothing erased can be read back from it.
    if (messages > 0 || unused.length > 0) {
      this.db.prepare("INSERT INTO messages_fts(messages_fts) VALUES('optimize')").run()
    }
    // The zeroed pages are in the write-ahead log until a checkpoint copies them over the file, and
    // the log keeps older copies of them too. Copying now and emptying the log leaves neither.
    this.db.pragma('wal_checkpoint(TRUNCATE)')
  }

  async countUnusedChats(ms: number, spare: string[] = []): Promise<number> {
    return this.unusedChats(this.now() - ms, false).filter((id) => !spare.includes(id)).length
  }

  /**
   * Chats whose last message (or start, with none) is before `before`, deleted ones too unless not
   * `deleted`. Pinned ones are kept (11.1), and snoozed ones, which you've said you'll come back
   * to, unless deleted or done.
   */
  private unusedChats(before: number, deleted = true): string[] {
    const rows = this.db
      .prepare(
        `SELECT id FROM (SELECT ${CHAT_COLUMNS} FROM chats)
         WHERE last_active_at < ? AND hand_off IS NULL
           AND ((pinned IS NULL AND (snoozed_until IS NULL OR archived_at IS NOT NULL)) OR deleted_at IS NOT NULL)${deleted ? '' : ' AND deleted_at IS NULL'}`,
      )
      .all(before) as { id: string }[]
    return rows.map((r) => r.id)
  }

  async addToolRun(run: ToolRun): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO tool_runs (id, chat_id, message_id, tool_call_id, tool_name, provider_id, model_id, input, output,
           output_length, outcome, allowed_by, reason, error, summary, started_at, finished_at)
         VALUES (@id, @chatId, @messageId, @toolCallId, @toolName, @providerId, @modelId, @input, @output,
           @outputLength, @outcome, @allowedBy, @reason, @error, @summary, @startedAt, @finishedAt)`,
      )
      .run({
        ...run,
        providerId: run.model.providerId,
        modelId: run.model.modelId,
        input: JSON.stringify(run.input ?? null),
        allowedBy: run.allowedBy,
        reason: run.reason ?? null,
        error: run.error ?? null,
        summary: run.summary ?? null,
      })
  }

  async listToolRuns(filter: { chatId?: string; toolName?: string; limit?: number } = {}): Promise<ToolRun[]> {
    const where = [filter.chatId ? 'r.chat_id = @chatId' : '', filter.toolName ? 'r.tool_name = @toolName' : '']
      .filter(Boolean)
      .join(' AND ')
    // With its chat's title (12.30): a deleted chat keeps its row, and its runs, until it's erased.
    const rows = this.db
      .prepare(
        `SELECT r.*, c.title AS chat_title, c.deleted_at AS chat_deleted_at
         FROM tool_runs r LEFT JOIN chats c ON c.id = r.chat_id
         ${where ? `WHERE ${where}` : ''} ORDER BY r.started_at DESC LIMIT @limit`,
      )
      .all({ chatId: filter.chatId, toolName: filter.toolName, limit: filter.limit ?? 500 }) as ToolRunRow[]
    return rows.map((row) => ({
      id: row.id,
      chatId: row.chat_id,
      messageId: row.message_id,
      toolCallId: row.tool_call_id,
      toolName: row.tool_name,
      model: { providerId: row.provider_id, modelId: row.model_id },
      input: JSON.parse(row.input) as unknown,
      output: row.output,
      outputLength: row.output_length,
      outcome: row.outcome,
      allowedBy: row.allowed_by,
      ...(row.reason !== null && { reason: row.reason }),
      ...(row.error !== null && { error: row.error }),
      ...(row.summary !== null && { summary: row.summary }),
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      ...(row.chat_title !== null && { chat: { title: row.chat_title, deleted: row.chat_deleted_at !== null } }),
    }))
  }

  async logUsage(entry: UsageEntry): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO usage_log (at, chat_id, kind, provider_id, model_id, usage, temporary)
         VALUES (@at, @chatId, @kind, @providerId, @modelId, @usage, @temporary)`,
      )
      .run({
        at: entry.at,
        chatId: entry.chatId,
        kind: entry.kind,
        providerId: entry.model.providerId,
        modelId: entry.model.modelId,
        usage: JSON.stringify(entry.usage),
        temporary: entry.temporary ? 1 : 0,
      })
  }

  async listUsage(since: number): Promise<UsageEntry[]> {
    const rows = this.db
      .prepare(
        'SELECT at, chat_id, kind, provider_id, model_id, usage, temporary FROM usage_log WHERE at >= ? ORDER BY at',
      )
      .all(since) as {
      at: number
      chat_id: string
      kind: string
      provider_id: string
      model_id: string
      usage: string
      temporary: number
    }[]
    return rows.map((row) => ({
      at: row.at,
      chatId: row.chat_id,
      kind: row.kind as UsageEntry['kind'],
      model: { providerId: row.provider_id as ModelRef['providerId'], modelId: row.model_id },
      usage: JSON.parse(row.usage) as TokenUsage,
      ...(row.temporary ? { temporary: true } : {}),
    }))
  }

  /**
   * Encrypts the file with a new key (7.20), every page rewritten. In WAL mode the new pages only
   * count once the rewrite commits, so a crash partway leaves the file on the old key, whole. The
   * log is emptied before, so every page in it is on one key, and after, so no page is left on
   * the old one.
   */
  rekey(key: string): void {
    checkKey(key)
    this.db.pragma('wal_checkpoint(TRUNCATE)')
    this.db.pragma(`rekey = "x'${key}'"`)
    this.db.pragma('wal_checkpoint(TRUNCATE)')
  }

  /** How big the database is, in bytes: what rekey rewrites, at about 100 MB a second. */
  size(): number {
    const pages = this.db.pragma('page_count', { simple: true }) as number
    return pages * (this.db.pragma('page_size', { simple: true }) as number)
  }

  close(): void {
    this.db.close()
  }
}
