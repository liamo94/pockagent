/**
 * Skills (9.8): folders of instructions for a kind of task, each with a SKILL.md whose front matter
 * says its name and when to use it. The model sees every skill's name and description, and loads
 * one's instructions only when a task needs it, so a dozen skills cost a few lines of prompt, not a
 * dozen documents. The format is Claude Code's (Anthropic's Agent Skills), so its skills work here.
 * See docs/concepts/skills.md.
 */

/**
 * Where a skill comes from: added in pockagent, Claude Code's own, a linked folder's, a plugin's
 * (9.9), or Codex's own, which only its chats offer (its app-server's `skills/list`).
 */
export type SkillSource = 'pockagent' | 'claude-code' | 'folder' | 'plugin' | 'codex'

export interface SkillInfo {
  /** Fixed for its source and folder: `pockagent:review`, `claude-code:how`, `folder:<hash>:db`. */
  id: string
  name: string
  description: string
  source: SkillSource
  /** The skill's folder. */
  dir: string
  /** For a folder's skill, the folder it's in (its chats get it). */
  folder?: string
  /** For a plugin's skill, the plugin's name (9.9). */
  plugin?: string
  /** Its other files, by path inside its folder, for the model to read. */
  files: string[]
  /** Off in Settings: neither the model nor the / menu has it. */
  enabled: boolean
  /** Only you can pick it, from the / menu (`disable-model-invocation: true`, as in Claude Code). */
  youOnly?: true
  /** Another source's skill with the same name wins (a folder's, yours, a plugin's, then Claude Code's). */
  shadowedBy?: SkillSource
}

/** A skill picked for one message (the `$` or / menu), as its attachment says. */
export interface SkillLink {
  name: string
  source: SkillSource
  /** Codex's own skill: its SKILL.md, which Codex loads itself (its `skill` input). */
  path?: string
}

export const SKILL_SOURCE_NAMES: Record<SkillSource, string> = {
  pockagent: 'Yours',
  'claude-code': 'Claude Code',
  folder: 'This folder',
  plugin: 'Plugin',
  codex: 'Codex',
}

/** A SKILL.md read: its front matter's name and description, and the instructions after. */
export interface ParsedSkill {
  name: string
  description: string
  body: string
  youOnly: boolean
}

/**
 * Reads a SKILL.md: `---`, then `key: value` lines (quoted or not, or a `|` or `>` block), then
 * `---` and the instructions. Null without a name and a description.
 */
export function parseSkillFile(text: string): ParsedSkill | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text.replace(/^\uFEFF/, ''))
  if (!match) return null
  const fields = frontMatter(match[1]!)
  const name = fields.name?.trim()
  const description = fields.description?.trim()
  if (!name || !description) return null
  return {
    name,
    description,
    body: match[2]!.trim(),
    youOnly: /^(true|yes)$/i.test(fields['disable-model-invocation']?.trim() ?? ''),
  }
}

/** The plain fields of YAML front matter: enough for skills, not all of YAML. */
function frontMatter(yaml: string): Record<string, string> {
  const fields: Record<string, string> = {}
  const lines = yaml.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const field = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(lines[i]!)
    if (!field) continue
    const [, key, raw] = field as unknown as [string, string, string]
    if (/^[|>][-+]?$/.test(raw)) {
      // A block: the indented lines after, kept (|) or folded into one (>).
      const block: string[] = []
      while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]!) || lines[i + 1] === ''))
        block.push(lines[++i]!.trim())
      fields[key] = raw.startsWith('|') ? block.join('\n') : block.join(' ').replace(/\s+/g, ' ')
    } else if (raw.startsWith('"')) {
      fields[key] = unquote(raw)
    } else if (raw.startsWith("'")) {
      fields[key] = raw.replace(/^'|'$/g, '').replace(/''/g, "'")
    } else {
      // A plain value can go on over indented lines.
      let value = raw
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1]!)) value += ` ${lines[++i]!.trim()}`
      fields[key] = value.replace(/\s+#.*$/, '')
    }
  }
  return fields
}

/** A double-quoted YAML string's text. */
function unquote(raw: string): string {
  try {
    return JSON.parse(raw.replace(/"\s*$/, '"')) as string
  } catch {
    return raw.replace(/^"|"$/g, '')
  }
}
