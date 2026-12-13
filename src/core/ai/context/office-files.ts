import { Unzip, UnzipInflate } from 'fflate'
import { SaxesParser } from 'saxes'

/**
 * What's under every Word, Excel and PowerPoint file: a zip of XML files that point at each other
 * through relationships (`r:id`), with pictures beside them. Shared by office.ts (the text),
 * office-charts.ts (charts) and office-pictures.ts (pictures).
 */

export class TooBig extends Error {}

/** How much of the zip goes in at a time, so a file that unpacks hugely is stopped soon after the limit. */
const SLICE = 16 * 1024

/**
 * The files in the zip that `wanted` names, unpacked; the rest are skipped without unpacking.
 * Throws TooBig once more than `limit` bytes have come out, counting what really did: the sizes in
 * a zip's headers can lie. Throws for something that isn't a zip.
 */
export function unzip(data: Uint8Array, wanted: (name: string) => boolean, limit: number): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {}
  let unpacked = 0
  let found = false
  const unzipper = new Unzip((file) => {
    found = true
    if (!wanted(file.name)) return
    const chunks: Uint8Array[] = []
    file.ondata = (error, chunk, final) => {
      if (error) throw error
      unpacked += chunk.length
      if (unpacked > limit) throw new TooBig()
      chunks.push(chunk)
      if (final) files[file.name] = join(chunks)
    }
    file.start()
  })
  unzipper.register(UnzipInflate)
  for (let at = 0; at < data.length; at += SLICE) {
    unzipper.push(data.subarray(at, at + SLICE), at + SLICE >= data.length)
  }
  if (!found) throw new Error('Not a zip')
  return files
}

function join(chunks: Uint8Array[]): Uint8Array {
  if (chunks.length === 1) return chunks[0]!
  const out = new Uint8Array(chunks.reduce((total, c) => total + c.length, 0))
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

/** An XML file in the zip, as text, or null when there's none at `path`. */
export type Xml = (path: string) => string | null

export interface Tag {
  name: string
  /** By local name: `w:val` is `val`. */
  attributes: Record<string, string>
  /**
   * A prefixed `id` (`r:id`): which relationship the tag points at. Kept apart, since a slide's
   * `<p:sldId id="256" r:id="rId2">` has both.
   */
  relationship?: string
}

/**
 * Walks an XML file, calling back with each tag's local name (`w:p` is `p`) and the text. What's
 * in `mc:Fallback` is skipped: newer content (a text box, an equation) is saved twice, once as it
 * is and once as a fallback for older apps, so reading both would say it twice.
 */
export function walk(
  source: string,
  on: { open?: (tag: Tag) => void; close?: (name: string) => void; text?: (text: string) => void },
): void {
  const parser = new SaxesParser()
  const local = (name: string): string => name.slice(name.indexOf(':') + 1)
  let fallback = 0
  const open = (tag: Tag): void => {
    if (tag.name === 'Fallback') fallback++
    else if (!fallback) on.open?.(tag)
  }
  const close = (name: string): void => {
    if (name === 'Fallback') fallback--
    else if (!fallback) on.close?.(name)
  }
  parser.on('opentag', (tag) => {
    const attributes: Record<string, string> = {}
    let relationship: string | undefined
    for (const [key, value] of Object.entries(tag.attributes)) {
      if (local(key) === 'id' && key.includes(':')) relationship = String(value)
      else attributes[local(key)] = String(value)
    }
    open({ name: local(tag.name), attributes, relationship })
    if (tag.isSelfClosing) close(local(tag.name))
  })
  parser.on('closetag', (tag) => {
    if (!tag.isSelfClosing) close(local(tag.name))
  })
  parser.on('text', (text) => {
    if (!fallback) on.text?.(text)
  })
  parser.write(source).close()
}

/** A file's relationships: which file each `r:id` points at, as a path from the zip's root. */
export function relationships(xml: Xml, from: string): Map<string, string> {
  const dir = from.slice(0, from.lastIndexOf('/'))
  const rels = xml(`${dir}/_rels/${from.slice(dir.length + 1)}.rels`)
  const targets = new Map<string, string>()
  if (!rels) return targets
  walk(rels, {
    open: (tag) => {
      const { Id: id, Target: target, TargetMode: mode } = tag.attributes
      // A picture linked rather than kept in the file points outside it.
      if (tag.name !== 'Relationship' || !id || !target || mode === 'External') return
      targets.set(id, target.startsWith('/') ? target.slice(1) : resolve(dir, target))
    },
  })
  return targets
}

/** `word` + `../media/a.png` is `media/a.png`. */
function resolve(dir: string, target: string): string {
  const parts = dir.split('/').filter(Boolean)
  for (const part of target.split('/')) {
    if (part === '..') parts.pop()
    else if (part !== '.') parts.push(part)
  }
  return parts.join('/')
}
