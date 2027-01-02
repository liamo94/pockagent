import { strFromU8, strToU8, unzipSync, Zip, ZipDeflate, ZipPassThrough } from 'fflate'
import { EXPORT_TABLES, type BlobTable, type ChatStore, type ExportRows } from './chat-store'
import { MIGRATIONS } from './sqlite-chat-store'

/**
 * Export everything (11.4): a zip of your chats and your setup, which pockagent can import again,
 * here or on another Mac. `pockagent.json` has the rows as the database keeps them, so nothing is
 * lost, and each attachment's bytes are a file of their own under `files/`. Not encrypted: it's a
 * copy for you to keep, as an exported Markdown file is.
 */

const DATA = 'pockagent.json'
const FORMAT = 'pockagent-export'
const fileOf = (table: BlobTable, id: string): string => `files/${table}/${id}`

interface ExportData {
  format: typeof FORMAT
  /** How many of the database's migrations it had: an older app can't read a newer one's rows. */
  schema: number
  exportedAt: number
  rows: ExportRows
}

/**
 * Writes the export, a piece at a time through `write`, so a big one never sits in memory whole:
 * everything, or only the chats `chatIds` names (11.8). Resolves to how many chats it holds.
 */
export async function writeExport(
  store: Pick<ChatStore, 'exportRows' | 'exportBlob'>,
  write: (chunk: Uint8Array) => Promise<void>,
  { chatIds, now = Date.now() }: { chatIds?: string[]; now?: number } = {},
): Promise<number> {
  const rows = store.exportRows(chatIds)
  const pending: Uint8Array[] = []
  let failed: Error | null = null
  const zip = new Zip((error, chunk) => {
    if (error) failed = error
    else pending.push(chunk)
  })
  const add = async (name: string, data: Uint8Array, squeeze: boolean): Promise<void> => {
    // Images and PDFs are compressed already; the JSON squeezes well.
    const file = squeeze ? new ZipDeflate(name, { level: 6 }) : new ZipPassThrough(name)
    zip.add(file)
    file.push(data, true)
    if (failed) throw failed
    for (const chunk of pending.splice(0)) await write(chunk)
  }
  const data: ExportData = { format: FORMAT, schema: MIGRATIONS.length, exportedAt: now, rows }
  await add(DATA, strToU8(JSON.stringify(data)), true)
  for (const table of ['attachments', 'prompt_attachments'] as const) {
    for (const row of rows[table]) {
      const bytes = store.exportBlob(table, row.id as string)
      if (bytes) await add(fileOf(table, row.id as string), bytes, false)
    }
  }
  zip.end()
  for (const chunk of pending.splice(0)) await write(chunk)
  // The chats you'd see: not workers' hidden ones (hand_off), which go with theirs.
  return rows.chats.filter((c) => !c.hand_off).length
}

/**
 * Reads an export: its rows, and each file's bytes by table and ID. Throws a sentence for a file
 * that isn't one, or one from a newer pockagent.
 */
export function readExport(zip: Uint8Array): {
  rows: ExportRows
  exportedAt: number
  blob: (table: BlobTable, id: string) => Uint8Array | null
} {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(zip)
  } catch {
    throw new Error('That isn’t a pockagent export: it isn’t a zip.')
  }
  const text = files[DATA]
  if (!text) throw new Error('That isn’t a pockagent export: it has no pockagent.json.')
  let data: Partial<ExportData>
  try {
    data = JSON.parse(strFromU8(text)) as Partial<ExportData>
  } catch {
    throw new Error('That pockagent export is damaged: its pockagent.json can’t be read.')
  }
  if (data.format !== FORMAT || typeof data.schema !== 'number' || typeof data.rows !== 'object' || !data.rows)
    throw new Error('That isn’t a pockagent export.')
  if (data.schema > MIGRATIONS.length)
    throw new Error('That export is from a newer pockagent. Update pockagent to import it.')
  const sent = data.rows as Partial<ExportRows>
  const rows = Object.fromEntries(
    EXPORT_TABLES.map((table) => [
      table,
      (Array.isArray(sent[table]) ? sent[table] : []).filter((r) => typeof r === 'object' && r !== null),
    ]),
  ) as ExportRows
  return {
    rows,
    exportedAt: typeof data.exportedAt === 'number' ? data.exportedAt : 0,
    blob: (table, id) => files[fileOf(table, id)] ?? null,
  }
}
