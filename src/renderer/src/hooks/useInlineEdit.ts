import { useState, type KeyboardEvent } from 'react'

export interface InlineEditState {
  /** What you've typed, or null when you aren't editing. */
  draft: string | null
  setDraft(text: string): void
  /** Starts editing, from the current value. */
  start(): void
  /** Stops editing, saving the draft unless it's unchanged, or empty without `allowEmpty`. */
  save(): void
  cancel(): void
  /** Enter saves (Shift+Enter is left for a new line), Escape cancels. */
  onKeyDown(e: KeyboardEvent<HTMLElement>): void
}

/**
 * Editing something in place: a chat's name, or your last message. `check` can change what's
 * saved, or return null to keep editing (a message's secrets, lib/secrets.ts). `allowEmpty` saves
 * an empty draft too, for a name you can clear (a key's, 12.8).
 */
export function useInlineEdit(
  value: string,
  onSave: (text: string) => void,
  { check, allowEmpty = false }: { check?: (draft: string) => string | null; allowEmpty?: boolean } = {},
): InlineEditState {
  const [draft, setDraft] = useState<string | null>(null)

  const save = (): void => {
    if (draft === null) return
    const changed = (allowEmpty || draft.trim() !== '') && draft !== value
    const saved = changed && check ? check(draft) : draft
    if (saved === null) return
    setDraft(null)
    if (changed) onSave(saved)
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
