import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { chatLink } from '@shared/deep-link'
import { chatToMarkdown, markdownFileName } from '@shared/markdown'
import type { Chat, Message, ModelRef, VaultNote } from '@shared/types'

/**
 * The vault (11.11): a folder of Markdown files you pick in Settings, one for each thing you save
 * from Export…, with front matter saying where it came from. An Obsidian vault works as one: the
 * front matter is properties there, and its tags are tags.
 */

/** How many of the newest files Saved… reads, so a big Obsidian vault doesn't slow it down. */
const MOST_FILES = 500

const pad = (n: number): string => String(n).padStart(2, '0')
const localDay = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const localTime = (d: Date): string => `${localDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`

/**
 * What a save writes: front matter (the chat's title, the models that answered, when, a link back
 * to the chat and its tags), then the Markdown Export… writes. A temporary chat has no link: it's
 * gone once you leave it. Tags lose their spaces, which Obsidian's tags can't have.
 */
export function vaultNote(
  chat: Pick<Chat, 'id' | 'title' | 'tags' | 'temporary'>,
  messages: Message[],
  modelName: (ref: ModelRef) => string,
  savedAt: Date,
): string {
  const models = [...new Set(messages.flatMap((m) => (m.role === 'assistant' && m.model ? [modelName(m.model)] : [])))]
  const lines = [
    `title: ${JSON.stringify(chat.title)}`,
    ...(models.length > 0 ? [`models: ${JSON.stringify(models)}`] : []),
    `saved: ${localTime(savedAt)}`,
    ...(chat.temporary ? [] : [`chat: ${JSON.stringify(chatLink(chat.id))}`]),
    ...(chat.tags.length > 0 ? [`tags: ${JSON.stringify(chat.tags.map((t) => t.replace(/\s+/g, '-')))}`] : []),
    'source: pockagent',
  ]
  return `---\n${lines.join('\n')}\n---\n\n${chatToMarkdown(chat, messages, modelName)}`
}

/**
 * Writes a note to the vault as a new file, named after the chat and the day ("Tax 2026-12-14.md",
 * then "Tax 2026-12-14 2.md"), never over one that's there. Resolves to its name.
 */
export async function saveToVault(folder: string, title: string, note: string, savedAt: Date): Promise<string> {
  const isFolder = await stat(folder).then(
    (s) => s.isDirectory(),
    () => false,
  )
  if (!isFolder)
    throw new Error(`Your vault folder isn't there any more (${folder}). Pick another in Settings → Vault.`)
  const base = markdownFileName(title).replace(/\.md$/, '') + ` ${localDay(savedAt)}`
  for (let n = 1; ; n++) {
    const fileName = `${base}${n === 1 ? '' : ` ${n}`}.md`
    try {
      await writeFile(join(folder, fileName), note, { flag: 'wx' })
      return fileName
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}

/** Splits a file into its front matter's fields and the rest. Fields we didn't write are ignored. */
export function readNote(text: string): { fields: Record<string, unknown>; body: string } {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(text)
  if (!match) return { fields: {}, body: text }
  const fields: Record<string, unknown> = {}
  for (const line of match[1]!.split('\n')) {
    const field = /^(\w+):\s*(.*)$/.exec(line)
    if (!field) continue
    try {
      fields[field[1]!] = JSON.parse(field[2]!)
    } catch {
      fields[field[1]!] = field[2]
    }
  }
  return { fields, body: text.slice(match[0].length) }
}

/**
 * The notes pockagent saved in the vault (their front matter says `source: pockagent`), newest
 * first, with every word of `query` in their title or text. Other files there, such as the rest of
 * an Obsidian vault, are left out.
 */
export async function searchVault(folder: string, query: string): Promise<VaultNote[]> {
  const names = await readdir(folder).catch(() => [] as string[])
  const files = await Promise.all(
    names
      .filter((n) => n.endsWith('.md'))
      .map(async (fileName) => ({
        fileName,
        at: (await stat(join(folder, fileName)).catch(() => null))?.mtimeMs ?? 0,
      })),
  )
  const newest = files.sort((a, b) => b.at - a.at).slice(0, MOST_FILES)
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const notes: VaultNote[] = []
  for (const { fileName } of newest) {
    const text = await readFile(join(folder, fileName), 'utf8').catch(() => null)
    if (text === null) continue
    const { fields, body } = readNote(text)
    if (fields.source !== 'pockagent') continue
    const title = typeof fields.title === 'string' ? fields.title : fileName.replace(/\.md$/, '')
    const lower = `${title}\n${body}`.toLowerCase()
    if (!words.every((w) => lower.includes(w))) continue
    const lines = body.split('\n').filter((l) => l.trim() && !l.startsWith('#'))
    const snippet =
      (words.length > 0 ? lines.find((l) => words.some((w) => l.toLowerCase().includes(w))) : null) ?? lines[0] ?? ''
    const link = typeof fields.chat === 'string' ? /^pockagent:\/\/chat\/(.+)$/.exec(fields.chat)?.[1] : undefined
    notes.push({
      fileName,
      title,
      saved: typeof fields.saved === 'string' ? fields.saved : '',
      chatId: link ?? null,
      snippet: snippet.trim().slice(0, 160),
    })
  }
  return notes.sort((a, b) => b.saved.localeCompare(a.saved))
}

/** A file in the vault by its name, as the window sent it: never a path outside the folder. */
export function vaultFile(folder: string, fileName: string): string {
  const path = resolve(folder, fileName)
  if (!path.startsWith(resolve(folder) + sep) || !path.endsWith('.md'))
    throw new Error('That isn’t a file in your vault.')
  return path
}
