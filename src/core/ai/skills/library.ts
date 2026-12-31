import { createHash } from 'node:crypto'
import { cp, mkdir, readFile, realpath, rm, stat } from 'node:fs/promises'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, relative, sep } from 'node:path'
import { parseSkillFile, type ParsedSkill, type SkillInfo, type SkillSource } from '@shared/skills'
import { skillsNamed } from '@shared/skill-mentions'
import type { AttachmentInput } from '@shared/types'

/**
 * The skills there are (9.8): yours (added in Settings, kept in pockagent's own skills folder),
 * Claude Code's (`~/.claude/skills`, read and never changed, as its MCP servers are, 9.24), and a
 * linked folder's (`.claude/skills` in it), for that folder's chats. Each is a folder with a
 * SKILL.md. Two with the same name: the folder's wins, then yours, then Claude Code's.
 * See docs/concepts/skills.md.
 */

/** How deep, and how many, of a skill's other files are listed for the model. */
const FILES_DEPTH = 3
const MAX_FILES = 60
/** The most of one file the model is sent. */
export const MAX_SKILL_FILE_CHARS = 100_000

/** Which source wins a name, first first. */
const PRIORITY: SkillSource[] = ['folder', 'pockagent', 'plugin', 'claude-code']

export interface Skill extends SkillInfo {
  parsed: ParsedSkill
}

/** A skill as the attachment that sends it with a message: its instructions, under its name. */
export const skillAttachment = (skill: Skill): AttachmentInput => ({
  kind: 'skill',
  name: skill.name,
  mediaType: 'text/markdown',
  data: new TextEncoder().encode(skill.parsed.body),
  skill: { name: skill.name, source: skill.source },
})

/** The skills of `skills` that `text` names as `$name`, on and not shadowed, as attachments. */
export function namedSkillAttachments(skills: Skill[], text: string): AttachmentInput[] {
  const usable = skills.filter((s) => s.enabled && !s.shadowedBy)
  return skillsNamed(
    text,
    usable.map((s) => s.name),
  ).map((name) => skillAttachment(usable.find((s) => s.name === name)!))
}

export class SkillLibrary {
  /** Each SKILL.md read, with when it was changed, to read again only when it is. */
  private cache = new Map<string, { mtimeMs: number; parsed: ParsedSkill | null }>()

  constructor(
    private readonly deps: {
      /** pockagent's own skills folder. */
      ownDir: string
      /** Your home folder, read each time, where Claude Code's are (`~/.claude/skills`). */
      home: () => string
      /** Whether a skill is on (Settings). */
      enabled: (id: string) => boolean
      /** The skills folders of the plugins that are on (9.9), with each plugin's name. */
      pluginDirs?: () => { dir: string; plugin: string }[]
    },
  ) {}

  /** Every skill for chats linked to `folder` (or none), on or off, shadowed ones marked. */
  list(folder: string | null = null): Skill[] {
    const found = [
      ...(folder ? this.readDir(join(folder, '.claude', 'skills'), 'folder', folder) : []),
      ...this.readDir(this.deps.ownDir, 'pockagent'),
      ...(this.deps.pluginDirs?.() ?? []).flatMap(({ dir, plugin }) => this.readDir(dir, 'plugin', undefined, plugin)),
      ...this.readDir(join(this.deps.home(), '.claude', 'skills'), 'claude-code'),
    ]
    const winner = new Map<string, Skill>()
    for (const skill of found.toSorted((a, b) => PRIORITY.indexOf(a.source) - PRIORITY.indexOf(b.source))) {
      const first = winner.get(skill.name)
      if (first) skill.shadowedBy = first.source
      else if (skill.enabled) winner.set(skill.name, skill)
    }
    return found.toSorted(
      (a, b) => a.name.localeCompare(b.name) || PRIORITY.indexOf(a.source) - PRIORITY.indexOf(b.source),
    )
  }

  /** The skills a chat linked to `folder` uses: on, and not shadowed. */
  usable(folder: string | null): Skill[] {
    return this.list(folder).filter((s) => s.enabled && !s.shadowedBy)
  }

  /**
   * One of a skill's files, as text: by its path inside the skill's folder. Refuses a path that
   * leads out of it (`..`, a link elsewhere), and anything that isn't text.
   */
  async readFile(skill: Pick<SkillInfo, 'dir' | 'name'>, file: string): Promise<string> {
    const root = await realpath(skill.dir)
    const target = await realpath(join(skill.dir, file)).catch(() => null)
    if (!target || !(target === root || target.startsWith(root + sep))) {
      throw new Error(`${skill.name} has no file ${file}.`)
    }
    const info = await stat(target)
    if (!info.isFile()) throw new Error(`${file} in ${skill.name} is a folder, not a file.`)
    // Read whole only when it's near enough what's sent: a huge file is cut anyway.
    if (info.size > MAX_SKILL_FILE_CHARS * 8) throw new Error(`${file} in ${skill.name} is too big to read here.`)
    const data = await readFile(target)
    if (data.includes(0)) throw new Error(`${file} in ${skill.name} isn’t text, so it can’t be read here.`)
    const text = data.toString('utf8')
    return text.length > MAX_SKILL_FILE_CHARS
      ? `${text.slice(0, MAX_SKILL_FILE_CHARS)}\n[The rest is left out: it's too long.]`
      : text
  }

  /** Copies a folder with a SKILL.md into pockagent's own skills, named for it. Resolves to its name. */
  async add(from: string): Promise<string> {
    const text = await readFile(join(from, 'SKILL.md'), 'utf8').catch(() => null)
    if (text === null) throw new Error(`${basename(from)} has no SKILL.md, so it isn’t a skill.`)
    const parsed = parseSkillFile(text)
    if (!parsed) throw new Error('Its SKILL.md needs front matter with a name and a description.')
    const name = parsed.name.replace(/[^\w.-]+/g, '-').replace(/^[.-]+/, '') || 'skill'
    const to = join(this.deps.ownDir, name)
    if (await stat(to).catch(() => null)) throw new Error(`You have a skill called ${parsed.name} already.`)
    await mkdir(this.deps.ownDir, { recursive: true })
    await cp(from, to, { recursive: true, filter: (path) => !/(^|\/)(\.git|node_modules)(\/|$)/.test(path) })
    return parsed.name
  }

  /** Removes one of your own skills; Claude Code's and a folder's aren't pockagent's to remove. */
  async remove(id: string): Promise<void> {
    const skill = this.list().find((s) => s.id === id)
    if (!skill || skill.source !== 'pockagent') throw new Error('Only skills you added here can be removed here.')
    await rm(skill.dir, { recursive: true, force: true })
  }

  /** The skills in `dir`, each a folder with a SKILL.md. */
  private readDir(dir: string, source: SkillSource, folder?: string, plugin?: string): Skill[] {
    let names: string[]
    try {
      names = readdirSync(dir, { withFileTypes: true })
        .filter((d) => (d.isDirectory() || d.isSymbolicLink()) && !d.name.startsWith('.'))
        .map((d) => d.name)
    } catch {
      return []
    }
    const tag = folder ? `${createHash('sha1').update(folder).digest('hex').slice(0, 6)}:` : plugin ? `${plugin}:` : ''
    return names.flatMap((name): Skill[] => {
      const skillDir = join(dir, name)
      const read = this.read(skillDir)
      if (!read?.parsed) return []
      const id = `${source}:${tag}${name}`
      return [
        {
          id,
          name: read.parsed.name,
          description: read.parsed.description,
          source,
          dir: skillDir,
          ...(folder && { folder }),
          ...(plugin && { plugin }),
          files: read.files,
          enabled: this.deps.enabled(id),
          ...(read.parsed.youOnly && { youOnly: true as const }),
          parsed: read.parsed,
        },
      ]
    })
  }

  private read(dir: string): { parsed: ParsedSkill | null; files: string[] } | null {
    const path = join(dir, 'SKILL.md')
    let mtimeMs: number
    try {
      mtimeMs = statSync(path).mtimeMs
    } catch {
      return null
    }
    let known = this.cache.get(path)
    if (known?.mtimeMs !== mtimeMs) {
      known = { mtimeMs, parsed: parseSkillFile(readFileSync(path, 'utf8')) }
      this.cache.set(path, known)
    }
    // Its other files are listed each time: a few, and one added since shows.
    return { parsed: known.parsed, files: known.parsed ? listFiles(dir) : [] }
  }
}

/** A skill's other files, by path inside its folder, a few levels deep. */
function listFiles(dir: string): string[] {
  const files: string[] = []
  const walk = (at: string, depth: number): void => {
    if (depth > FILES_DEPTH || files.length >= MAX_FILES) return
    let entries
    try {
      entries = readdirSync(at, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries.toSorted((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
      const path = join(at, entry.name)
      if (entry.isDirectory()) walk(path, depth + 1)
      else if (files.length < MAX_FILES) {
        const rel = relative(dir, path)
        if (rel !== 'SKILL.md') files.push(rel)
      }
    }
  }
  walk(dir, 0)
  return files
}
