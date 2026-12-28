import { useEffect, useLayoutEffect, useRef } from 'react'
import {
  Annotation,
  Compartment,
  EditorSelection,
  EditorState,
  Prec,
  Transaction,
  type TransactionSpec,
} from '@codemirror/state'
import { EditorView, keymap, placeholder as placeholderText } from '@codemirror/view'
import { history, historyKeymap, insertNewline, isolateHistory, standardKeymap } from '@codemirror/commands'
import { takeUndo, type ComposerInput } from '@/lib/store'
import { mentionLinks, setMentions, type DrawnMention } from './composer-mentions'
import { composerMarkdown } from './composer-markdown'

/**
 * The composer's text box: a CodeMirror editor (Liam, 28 Dec), so Markdown can show as you type
 * it, which a `<textarea>` can't (it has one font). It stands in for the textarea it replaced:
 * the text is the draft's (`value`, `onChange`), and `ComposerInput` gives the rest of the app
 * what it used of the textarea — the text, the selection, focus and typing over the selection.
 */

/** A key pressed in the text box, with what the composer reads of it. */
export interface ComposerKey {
  key: string
  shiftKey: boolean
  altKey: boolean
  metaKey: boolean
  ctrlKey: boolean
  nativeEvent: KeyboardEvent
  currentTarget: ComposerInput
  preventDefault(): void
}

export interface ComposerEditorProps {
  /**
   * The chat whose draft it is ('' for the new chat). Undo starts afresh in each, so ⌘Z never
   * brings back another chat's text.
   */
  session: string
  value: string
  placeholder: string
  /** The text as you typed it, and where the caret is. */
  onChange(value: string, caret: number): void
  /** The caret moved, without the text changing. */
  onSelect(caret: number): void
  /** A key: the composer calls `preventDefault` when it acted on it, so the editor doesn't. */
  onKeyDown(event: ComposerKey): void
  onPaste(event: ClipboardEvent, input: ComposerInput): void
  /** A click at `at` in the text, with ⌘ held or not. */
  onClick(at: number, metaKey: boolean): void
  /** The registration the store keeps, so it can focus the box and move its caret. */
  inputRef(input: ComposerInput | null): void
  /** What VoiceOver hears it is: a combobox, with the `@` or `/` menu its list. */
  attributes: Record<string, string>
  mentions: DrawnMention[]
}

/** A change the app made to the text (a recalled message, dictation, a menu's pick), not typing. */
const fromApp = Annotation.define<boolean>()

/** Undo from nothing: what happens on another chat, or when the app empties the text (a send). */
function freshUndo(editor: EditorView, undo: Compartment): void {
  editor.dispatch({ effects: undo.reconfigure([]) })
  editor.dispatch({ effects: undo.reconfigure(history()) })
}

/**
 * Keys the editor handles itself: moving and selecting, deleting, ⌘A and ⌘Z. Not ↩ (the composer
 * sends, or makes code and list edits), nor ⌘↩, ⌘[ and the rest, which are the app's shortcuts.
 */
const KEYS = keymap.of([
  { key: 'Shift-Enter', run: insertNewline },
  ...historyKeymap,
  ...standardKeymap.filter((binding) => binding.key !== 'Enter' && binding.key !== 'Mod-Enter'),
])

/**
 * As the textarea looked: the message font and size (from the wrapper, not CodeMirror's
 * monospace), 16 px beside the text and 14 px above, growing with it to 200 px, then scrolling.
 */
const LOOK = EditorView.theme({
  '&': { color: 'inherit' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: 'inherit', maxHeight: '200px', overflowY: 'auto' },
  '.cm-content': { padding: '14px 16px 6px', caretColor: 'var(--foreground)', cursor: 'text', userSelect: 'text' },
  '.cm-line': { padding: '0' },
  '.cm-placeholder': { color: 'var(--muted-foreground)' },
  '.composer-mention-icon': {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'flex-start',
    // A little room before the name; the textarea's overlay had to fit it in the `@`.
    width: '1.1em',
    verticalAlign: '-0.12em',
  },
})

/**
 * Makes the editor's text `text`, as an app change (fromApp) that's one ⌘Z, after a hidden step back
 * to `from` first when it's given: changes left out of undo led from there, and that ⌘Z goes back
 * to it. A caret where text goes in ends up after it, as a textarea's did: after dictated words.
 */
function appChange(editor: EditorView, text: string, from?: string, extra: Partial<TransactionSpec> = {}): void {
  if (from !== undefined)
    editor.dispatch({
      changes: difference(editor.state.doc.toString(), from),
      annotations: [fromApp.of(true), Transaction.addToHistory.of(false)],
    })
  const changes = editor.state.changes(difference(editor.state.doc.toString(), text))
  editor.dispatch({
    changes,
    selection: editor.state.selection.map(changes, 1),
    annotations: [fromApp.of(true), isolateHistory.of('full')],
    ...extra,
  })
}

/** The smallest change that turns `from` into `to`, so the caret and undo keep their places. */
function difference(from: string, to: string): { from: number; to: number; insert: string } {
  let start = 0
  while (start < from.length && start < to.length && from[start] === to[start]) start++
  let endFrom = from.length
  let endTo = to.length
  while (endFrom > start && endTo > start && from[endFrom - 1] === to[endTo - 1]) {
    endFrom--
    endTo--
  }
  return { from: start, to: endFrom, insert: to.slice(start, endTo) }
}

/** The editor as the rest of the app sees it: what it used of the textarea. */
function inputFor(view: EditorView): ComposerInput {
  return {
    element: view.contentDOM,
    get value() {
      return view.state.doc.toString()
    },
    get selectionStart() {
      return view.state.selection.main.from
    },
    get selectionEnd() {
      return view.state.selection.main.to
    },
    setSelectionRange(start, end) {
      const length = view.state.doc.length
      view.dispatch({
        selection: EditorSelection.single(Math.min(start, length), Math.min(end, length)),
        scrollIntoView: true,
      })
    },
    focus: () => view.focus(),
    leavesLine(down) {
      // On the last row of a wrapped line (or the first, going up), wherever the caret is in it.
      const { main } = view.state.selection
      const line = view.state.doc.lineAt(main.head)
      const edge = view.moveToLineBoundary(main, down).head
      return down ? edge >= line.to : edge <= line.from
    },
    undoBackTo(text) {
      appChange(view, view.state.doc.toString(), text)
    },
    replace(from, to, insert, selectStart, selectEnd) {
      view.dispatch({
        changes: { from, to, insert },
        selection: EditorSelection.single(selectStart, selectEnd),
        userEvent: 'input',
        // Its own ⌘Z, not one with what you type straight after it.
        annotations: isolateHistory.of('full'),
        scrollIntoView: true,
      })
    },
  }
}

export function ComposerEditor(props: ComposerEditorProps) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  // The editor's handlers call the latest props, not the ones from when it was made.
  const latest = useRef(props)
  // First of its effects, so the ones below read this render's props.
  useLayoutEffect(() => {
    latest.current = props
  })
  const placeholder = useRef(new Compartment())
  const attributes = useRef(new Compartment())
  const undoSlot = useRef(new Compartment())

  useLayoutEffect(() => {
    const parent = host.current!
    const editor: EditorView = new EditorView({
      parent,
      state: EditorState.create({
        doc: latest.current.value,
        extensions: [
          undoSlot.current.of(history()),
          KEYS,
          LOOK,
          EditorView.lineWrapping,
          // The Mac's spelling, autocorrect and text replacements, as the textarea had them.
          EditorView.contentAttributes.of({
            spellcheck: 'true',
            autocorrect: 'on',
            autocapitalize: 'sentences',
            'data-composer-input': '',
          }),
          attributes.current.of(EditorView.contentAttributes.of(latest.current.attributes)),
          placeholder.current.of(placeholderText(latest.current.placeholder)),
          composerMarkdown(),
          mentionLinks(),
          EditorView.updateListener.of((update) => {
            const typed = update.transactions.some((t) => t.docChanged && !t.annotation(fromApp))
            const head = update.state.selection.main.head
            if (typed) latest.current.onChange(update.state.doc.toString(), head)
            else if (update.selectionSet && !update.docChanged) latest.current.onSelect(head)
          }),
          // Before the editor's own keys, so ↑ can recall a message and ↩ send.
          Prec.highest(
            EditorView.domEventHandlers({
              keydown(event) {
                let handled = event.defaultPrevented
                latest.current.onKeyDown({
                  key: event.key,
                  shiftKey: event.shiftKey,
                  altKey: event.altKey,
                  metaKey: event.metaKey,
                  ctrlKey: event.ctrlKey,
                  nativeEvent: event,
                  currentTarget: inputFor(editor),
                  preventDefault() {
                    handled = true
                    event.preventDefault()
                  },
                })
                return handled
              },
              paste(event) {
                latest.current.onPaste(event, inputFor(editor))
                return event.defaultPrevented
              },
              // Files dropped on it attach (the composer's own drop), rather than going in as text.
              drop: (event) => !!event.dataTransfer?.files.length,
              click(event) {
                const at = editor.posAtCoords({ x: event.clientX, y: event.clientY })
                if (at !== null) latest.current.onClick(at, event.metaKey)
                return false
              },
            }),
          ),
        ],
      }),
    })
    view.current = editor
    latest.current.inputRef(inputFor(editor))
    editor.dispatch({ effects: setMentions.of(latest.current.mentions) })
    editor.focus()
    return () => {
      latest.current.inputRef(null)
      editor.destroy()
      view.current = null
    }
  }, [])

  // The draft changed other than by typing: the editor takes the new text, as the smallest change.
  // Before paint (and inside a flushSync), so whoever changed it can put the caret straight after.
  // It's one ⌘Z of its own, unless takeUndo says otherwise. Left out of undo, the steps before it
  // would be carried across it, and ⌘Z would put back old text in among the new.
  const mentionsKey = JSON.stringify(props.mentions)
  const session = useRef(props.session)
  useLayoutEffect(() => {
    const editor = view.current
    if (!editor) return
    const effects = setMentions.of(latest.current.mentions)
    const undo = takeUndo(props.session, props.value)
    if (editor.state.doc.toString() === props.value) return void editor.dispatch({ effects })
    // Another chat's draft, or the draft emptied (a sent message, say): undo starts afresh after it.
    const fresh = session.current !== props.session || props.value === ''
    const outside = fresh || undo?.kind === 'skip'
    appChange(editor, props.value, undo?.kind === 'from' && !fresh ? undo.text : undefined, {
      effects,
      ...(outside && { annotations: [fromApp.of(true), Transaction.addToHistory.of(false)] }),
    })
    if (fresh && session.current === props.session) freshUndo(editor, undoSlot.current)
  }, [props.value, props.session, mentionsKey])

  useEffect(() => {
    view.current?.dispatch({ effects: placeholder.current.reconfigure(placeholderText(props.placeholder)) })
  }, [props.placeholder])

  // Another chat: a fresh undo history, after its text has gone in.
  useLayoutEffect(() => {
    const editor = view.current
    if (!editor || session.current === props.session) return
    session.current = props.session
    freshUndo(editor, undoSlot.current)
  }, [props.session])

  const attributesKey = JSON.stringify(props.attributes)
  useEffect(() => {
    view.current?.dispatch({
      effects: attributes.current.reconfigure(EditorView.contentAttributes.of(latest.current.attributes)),
    })
  }, [attributesKey])

  return <div ref={host} className="composer-editor message-font text-md" />
}
