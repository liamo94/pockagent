import { useMemo, useState } from 'react'
import { SparklesIcon } from 'lucide-react'
import { chipOffer } from '@shared/clipboard-chip'
import { suggestionsFor, type Suggestion } from '@shared/suggestions'
import { attachClipboard } from '@/lib/attach'
import { attachFromApp } from '@/lib/came-from'
import { composerElement, useDraft, useStore } from '@/lib/store'

/**
 * Suggestions in an empty chat (10.6): things to ask about the tab or files of the app you came
 * from, or what you copied, written by pockagent (shared/suggestions.ts), and saved prompts that
 * fit. One attaches what it's about and fills in the composer; you send it. Gone once you type.
 */
export function Suggestions({ chatId }: { chatId: string | null }) {
  const on = useStore((s) => s.settings?.suggestions ?? true)
  const cameFrom = useStore((s) => (s.settings?.cameFromChip === 'off' ? null : s.cameFrom))
  const clipboardOffer = useStore((s) => s.clipboardOffer)
  const clipboardChip = useStore((s) => s.settings?.clipboardChip ?? 'show')
  const prompts = useStore((s) => s.prompts)
  const picks = useStore((s) => s.picks)
  const typed = useDraft(chatId).text.trim() !== ''
  // How recently saved prompts were used is worked out from when the empty chat showed.
  const [now] = useState(Date.now)
  const suggestions = useMemo(
    () =>
      suggestionsFor({
        cameFrom,
        clipboard: chipOffer(clipboardOffer, clipboardChip),
        prompts,
        picks,
        now,
      }),
    [cameFrom, clipboardOffer, clipboardChip, prompts, picks, now],
  )
  if (!on || typed || suggestions.length === 0) return null

  const pick = async (suggestion: Suggestion): Promise<void> => {
    const state = useStore.getState()
    const prompt = suggestion.promptId && state.prompts.find((p) => p.id === suggestion.promptId)
    if (prompt) return state.runPrompt(prompt)
    if ((suggestion.attach === 'tab' || suggestion.attach === 'files') && state.cameFrom) {
      const offer = state.cameFrom
      state.setCameFrom(null)
      await attachFromApp(offer, chatId)
    }
    if (suggestion.attach === 'clipboard') {
      await attachClipboard(chatId)
      state.dismissClipboardOffer()
    }
    state.updateDraft(chatId, (draft) => ({ ...draft, text: suggestion.text }))
    state.focusComposer()
    requestAnimationFrame(() => {
      const input = composerElement()
      input?.setSelectionRange(input.value.length, input.value.length)
    })
  }

  return (
    <div className="mt-4 flex max-w-md flex-wrap justify-center gap-1.5">
      {suggestions.map((suggestion) => (
        <button
          key={suggestion.promptId ?? suggestion.text}
          type="button"
          onClick={() => void pick(suggestion)}
          className="flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-xs text-foreground hover:border-brand"
        >
          {suggestion.promptId && <SparklesIcon className="size-3 text-brand" />}
          {suggestion.unfinished ? `${suggestion.text}…` : suggestion.text}
        </button>
      ))}
    </div>
  )
}
