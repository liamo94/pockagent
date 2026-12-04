import { useState, type KeyboardEvent } from 'react'

export interface InlineEditState {
  /** What you've typed, or null when you aren't editing. */
  draft: string | null
  setDraft(text: string): void
  /** Starts editing, from the current value. */
  start(): void
  /** Stops editing, saving the draft unless it's empty or unchanged. */
  save(): void
  cancel(): void
  /** Enter saves (Shift+Enter is left for a new line), Escape cancels. */
  onKeyDown(e: KeyboardEvent<HTMLElement>): void
}

/** Editing something in place: a chat's name, or your last message. */
export function useInlineEdit(value: string, onSave: (text: string) => void): InlineEditState {
  const [draft, setDraft] = useState<string | null>(null)

  const save = (): void => {
    if (draft === null) return
    setDraft(null)
    if (draft.trim() && draft !== value) onSave(draft)
  }
  const cancel = (): void => setDraft(null)

  return {
    draft,
    setDraft,
    start: () => setDraft(value),
    save,
    cancel,
    onKeyDown: (e) => {
      // Handling ⌘↩ here also stops it pasting the last reply (useShortcuts skips handled keys).
      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
        e.preventDefault()
        save()
      }
      if (e.key === 'Escape') {
        // Or Esc would also hide the window.
        e.stopPropagation()
        cancel()
      }
    },
  }
}
