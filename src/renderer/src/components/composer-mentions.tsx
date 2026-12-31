import { createRoot, type Root } from 'react-dom/client'
import { FolderIcon, MessagesSquareIcon, SparklesIcon } from 'lucide-react'
import { StateEffect, StateField, type EditorState, type Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { pathAndLines } from '@shared/linked-lines'
import { FileIcon } from './FileIcon'

/**
 * Each file, folder or chat an `@` mention attached, and each skill a `$` named, drawn as a link in
 * the composer's text, as T3 Code has, in place of a chip (Liam's list): its icon where the `@` or
 * `$` is, its name in the link colour. ⌘ over one gives the pointer and an underline, as in an editor; ⌘-click opens it
 * (Composer.tsx, `openLinkAt`). The text stays as typed, `@name` or `$name`, so what's sent is
 * unchanged.
 */

type LinkKind = 'file' | 'folder' | 'chat' | 'skill'

/** What a mentioned file, folder or chat does as a link. */
export interface MentionLink {
  kind: LinkKind
  /**
   * What ⌘-click does: Quick Look for a file, picking files for a folder, opening a chat, a skill's
   * SKILL.md in your editor.
   */
  onOpen?: () => void
  /** What it does, for VoiceOver: "Quick Look it". */
  label: string
  /** Still being made, like a linked chat's summary: drawn faint until it's ready. */
  waiting?: boolean
  /** What hovering shows: a skill's description. */
  title?: string
}

/** A link in the text: where it is, and what it's of. */
export interface DrawnMention {
  from: number
  to: number
  kind: LinkKind
  /** What its `@` names: the file's path, for its icon. */
  name: string
  /** Still being made, like a linked chat's summary: drawn faint until it's ready. */
  waiting?: boolean
  /** What hovering shows: a skill's description. */
  title?: string
}

export const setMentions = StateEffect.define<DrawnMention[]>()
/** The link under the pointer while ⌘ is held, by its place in the list, or null. */
const setHot = StateEffect.define<number | null>()

/** The icon in place of the `@`, as wide as the `@` was, so nothing after it moves. */
class MentionIcon extends WidgetType {
  private root: Root | null = null
  constructor(
    readonly kind: DrawnMention['kind'],
    readonly name: string,
  ) {
    super()
  }
  eq(other: MentionIcon): boolean {
    return other.kind === this.kind && other.name === this.name
  }
  toDOM(): HTMLElement {
    const span = document.createElement('span')
    span.className = 'composer-mention-icon'
    span.setAttribute('aria-hidden', 'true')
    this.root = createRoot(span)
    this.root.render(
      this.kind === 'skill' ? (
        <SparklesIcon className="size-[0.85em] text-muted-foreground" />
      ) : this.kind === 'chat' ? (
        <MessagesSquareIcon className="size-[0.85em] text-muted-foreground" />
      ) : this.kind === 'folder' ? (
        <FolderIcon className="size-[0.85em] text-muted-foreground" />
      ) : (
        // Lines of a file (`@src/app.ts:30-40`) take the file's icon.
        <FileIcon path={pathAndLines(this.name)?.path ?? this.name} className="size-[0.85em]" />
      ),
    )
    return span
  }
  destroy(): void {
    const root = this.root
    // Not while React may be rendering: CodeMirror can drop a widget during a dispatch.
    queueMicrotask(() => root?.unmount())
  }
}

function draw(mentions: DrawnMention[], hot: number | null, length: number): DecorationSet {
  const ranges: Range<Decoration>[] = []
  mentions.forEach((m, i) => {
    if (m.from < 0 || m.to > length || m.to - m.from < 2) return
    ranges.push(Decoration.replace({ widget: new MentionIcon(m.kind, m.name) }).range(m.from, m.from + 1))
    const className = ['text-mention', hot === i && 'underline', m.waiting && 'animate-pulse opacity-60']
      .filter(Boolean)
      .join(' ')
    const attributes: Record<string, string> = { 'data-link': String(i), ...(m.title && { title: m.title }) }
    ranges.push(Decoration.mark({ class: className, attributes }).range(m.from + 1, m.to))
  })
  return Decoration.set(ranges, true)
}

const mentionsField = StateField.define<{ mentions: DrawnMention[]; hot: number | null; drawn: DecorationSet }>({
  create: () => ({ mentions: [], hot: null, drawn: Decoration.none }),
  update(value, tr) {
    let { mentions, hot } = value
    let changed = false
    for (const effect of tr.effects) {
      if (effect.is(setMentions)) {
        mentions = effect.value
        changed = true
      } else if (effect.is(setHot)) {
        hot = effect.value
        changed = true
      }
    }
    if (changed) return { mentions, hot, drawn: draw(mentions, hot, tr.newDoc.length) }
    if (tr.docChanged) return { mentions, hot, drawn: value.drawn.map(tr.changes) }
    return value
  },
  // The icon replaces the `@`, so the caret steps over it as one.
  provide: (field) => EditorView.decorations.from(field, (value) => value.drawn),
})

/**
 * Where the links are in the text now, as drawn: composer-markdown.ts leaves them as they are, so
 * a file called `__init__.py` keeps its underscores rather than turning bold.
 */
export function mentionSpans(state: EditorState): { from: number; to: number }[] {
  const spans: { from: number; to: number }[] = []
  const drawn = state.field(mentionsField, false)?.drawn
  drawn?.between(0, state.doc.length, (from, to) => void spans.push({ from, to }))
  return spans
}

/** Whether the links changed in `update`, so what's drawn around them should be drawn again. */
export const mentionsChanged = (update: ViewUpdate): boolean =>
  update.startState.field(mentionsField, false)?.drawn !== update.state.field(mentionsField, false)?.drawn

/** Which link a point in the window is over, by its place in the list. */
function linkAt(view: EditorView, x: number, y: number): number | null {
  const { mentions } = view.state.field(mentionsField)
  const at = view.posAtCoords({ x, y }, false)
  const found = mentions.findIndex((m) => at >= m.from && at < m.to)
  if (found === -1) return null
  // posAtCoords gives the nearest place; only count it if the point is over the link's text.
  const start = view.coordsAtPos(mentions[found]!.from, 1)
  const end = view.coordsAtPos(mentions[found]!.to, -1)
  if (!start || !end) return null
  return y >= Math.min(start.top, end.top) && y <= Math.max(start.bottom, end.bottom) ? found : null
}

/** ⌘ over a link: the pointer and an underline. Without ⌘ a click puts the caret there. */
const commandHover = ViewPlugin.fromClass(
  class {
    point: { x: number; y: number } | null = null
    meta = false
    constructor(readonly view: EditorView) {
      window.addEventListener('keydown', this.key)
      window.addEventListener('keyup', this.key)
      window.addEventListener('blur', this.blur)
    }
    update(): void {}
    refresh(): void {
      const over = this.meta && this.point ? linkAt(this.view, this.point.x, this.point.y) : null
      this.view.contentDOM.style.cursor = over === null ? '' : 'pointer'
      if (this.view.state.field(mentionsField).hot !== over)
        // Not inside an update: this runs from DOM events.
        this.view.dispatch({ effects: setHot.of(over) })
    }
    key = (e: KeyboardEvent): void => {
      if (e.key !== 'Meta' || this.meta === e.metaKey) return
      this.meta = e.metaKey
      this.refresh()
    }
    // ⌘-Tab away lets go of ⌘ where this can't hear it.
    blur = (): void => {
      this.meta = false
      this.refresh()
    }
    destroy(): void {
      window.removeEventListener('keydown', this.key)
      window.removeEventListener('keyup', this.key)
      window.removeEventListener('blur', this.blur)
    }
  },
  {
    eventHandlers: {
      mousemove(e) {
        this.point = { x: e.clientX, y: e.clientY }
        this.meta = e.metaKey
        this.refresh()
      },
      mouseleave() {
        this.point = null
        this.refresh()
      },
    },
  },
)

export const mentionLinks = () => [mentionsField, commandHover]
