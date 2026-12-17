import { useRef, useState } from 'react'
import { newChatStart } from '@shared/command-context'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { reportErrors } from '@/lib/api'
import { useSecretsBeforeSave } from '@/lib/secrets'
import { useCurrentChat, useStore } from '@/lib/store'
import { SaveSecretsBar } from './SecretsBar'

/**
 * ⌘K's "System prompt…": the chat on screen's own system prompt, sent in place of your custom
 * instructions. A new chat keeps it until its first message saves the chat.
 */
export function SystemPromptDialog() {
  const open = useStore((s) => s.systemPromptOpen)
  const setOpen = useStore((s) => s.setSystemPromptOpen)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {/* The theme's background lets the window's blur through, so the dialog uses the popover's. */}
      <DialogContent className="gap-3 bg-popover p-4 sm:max-w-lg">
        {open && <Editor close={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function Editor({ close }: { close: () => void }) {
  const chat = useCurrentChat()
  const draft = useStore((s) => newChatStart(s).systemPrompt)
  const custom = useStore((s) => s.settings?.systemPrompt ?? '')
  const setSystemPrompt = useStore((s) => s.setSystemPrompt)
  const own = chat ? chat.systemPrompt : draft
  // It starts from what the chat sends now, so you can change your custom instructions for it.
  const [text, setText] = useState(own ?? custom)
  const field = useRef<HTMLTextAreaElement>(null)
  const secrets = useSecretsBeforeSave('the system prompt', { chatId: chat?.id ?? null, field })

  const save = (value: string | null): void => {
    reportErrors(setSystemPrompt(value))
    close()
  }
  // Unchanged, it stays as it was: your custom instructions keep following Settings, and a
  // persona's stays the persona's.
  const submit = (): void => (text === (own ?? custom) ? close() : secrets.attempt(text, save))

  return (
    <>
      <DialogHeader className="text-left">
        <DialogTitle className="text-base">System prompt</DialogTitle>
        {/* What the field is for comes first, then where its text comes from now (Phase 12's
            closing review: it opened with the global setting, not this chat). */}
        <DialogDescription>
          What this chat's model reads before your messages.{' '}
          {own !== null
            ? 'This chat has its own, in place of your custom instructions.'
            : custom
              ? 'It starts as your custom instructions; changing it here changes this chat only.'
              : 'Nothing is sent now. What you write here goes to this chat only.'}
        </DialogDescription>
      </DialogHeader>
      <Textarea
        ref={field}
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.metaKey) {
            e.preventDefault()
            submit()
          }
        }}
        // An example where there's nothing yet; otherwise what saving it empty does.
        placeholder={
          own === null && !custom
            ? 'e.g. Answer in British English and keep it short.'
            : 'Empty: this chat sends no instructions.'
        }
        className="max-h-[50vh] min-h-32 text-sm"
      />
      <SaveSecretsBar stop={secrets.stop} />
      <DialogFooter className="flex-row justify-end">
        {own !== null && (
          <Button variant="ghost" className="mr-auto" onClick={() => save(null)}>
            Use custom instructions
          </Button>
        )}
        <Button variant="outline" onClick={close}>
          Cancel
        </Button>
        {/* Nothing to save until it changes; ⌘↩ saves from the box. */}
        <Button onClick={submit} disabled={text === (own ?? custom)} title="Save (⌘↩)">
          Save
        </Button>
      </DialogFooter>
    </>
  )
}
