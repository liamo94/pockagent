import { useRef, useState } from 'react'
import { PinIcon, TriangleAlertIcon, XIcon } from 'lucide-react'
import { pinsLevel } from '@shared/capabilities'
import { pinTokens } from '@shared/pins'
import type { Pin } from '@shared/types'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { api, reportErrors } from '@/lib/api'
import { useSecretsBeforeSave } from '@/lib/secrets'
import { useCurrentModelInfo, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { SaveSecretsBar } from './SecretsBar'

const NO_PINS: Pin[] = []

/**
 * What's pinned to the chat, as chips above the composer: there only when something is, since
 * each goes with every message. Click one to read or edit it; × unpins it. The chips turn amber
 * when pins take a quarter of the model's room, and red when the system prompt with them doesn't
 * fit at all, which stops sending (shared/capabilities.ts).
 */
export function PinnedStrip({ chatId }: { chatId: string }) {
  const pins = useStore((s) => s.pins[chatId] ?? NO_PINS)
  const setPinEditor = useStore((s) => s.setPinEditor)
  const unpin = useStore((s) => s.unpin)
  const size = useStore((s) => (s.contextSize?.chatId === chatId ? s.contextSize.size : null))
  const model = useCurrentModelInfo()
  if (pins.length === 0) return null
  const level = pinsLevel(size)
  const name = model?.name ?? 'this model'
  const share = size?.pins ? Math.round((size.pins.tokens / size.limit) * 100) : 0
  const warning =
    level === 'too-big'
      ? `Too long for ${name}: your pins and instructions alone are more than it can read. Unpin something or switch model.`
      : level === 'big'
        ? `Pins take about ${share}% of what ${name} can read, in every message, and summarising the chat can’t shrink them.`
        : null
  return (
    <div className="mx-auto mb-2 flex max-w-reading flex-wrap items-center gap-1.5" aria-label="Pinned">
      {pins.map((pin) => (
        <div
          key={pin.id}
          className={cn(
            'flex max-w-56 min-w-0 items-center rounded-full border bg-card text-xs text-muted-foreground',
            level === 'big' && 'border-amber-500/40 text-amber-700 dark:text-amber-400',
            level === 'too-big' && 'border-destructive/40 text-destructive',
          )}
        >
          <button
            type="button"
            title={`Sent with every message: about ${pinTokens(pin).toLocaleString('en-US')} tokens`}
            onClick={() => setPinEditor({ chatId, pinId: pin.id })}
            className="flex min-w-0 items-center gap-1 rounded-l-full py-1 pr-1 pl-2.5 hover:text-foreground"
          >
            <PinIcon className="size-3 shrink-0 text-brand" />
            <span className="truncate">{pin.name}</span>
          </button>
          <button
            type="button"
            aria-label={`Unpin ${pin.name}`}
            title={`Unpin ${pin.name}`}
            onClick={() => reportErrors(unpin(pin))}
            className="rounded-r-full py-1 pr-2 pl-0.5 hover:text-foreground"
          >
            <XIcon className="size-3" />
          </button>
        </div>
      ))}
      {warning && (
        <span
          title={warning}
          className={cn(
            'flex items-center gap-1 text-2xs',
            level === 'too-big' ? 'text-destructive' : 'text-amber-700 dark:text-amber-400',
          )}
        >
          <TriangleAlertIcon className="size-3 shrink-0" />
          {level === 'too-big' ? `Too long for ${name}` : `${share}% of ${name}’s room`}
        </span>
      )}
    </div>
  )
}

/** ⌘K's "Pin a note…", and a pin's chip: read and edit a pin, or write a new note to pin. */
export function PinDialog() {
  const editor = useStore((s) => s.pinEditor)
  const setPinEditor = useStore((s) => s.setPinEditor)
  const pin = useStore((s) => (editor?.pinId ? s.pins[editor.chatId]?.find((p) => p.id === editor.pinId) : undefined))
  const close = (): void => {
    setPinEditor(null)
    useStore.getState().focusComposer()
  }
  return (
    <Dialog open={!!editor} onOpenChange={(open) => !open && close()}>
      {/* The theme's background lets the window's blur through, so the dialog uses the popover's. */}
      <DialogContent className="gap-3 bg-popover p-4 sm:max-w-lg">
        {editor && <PinEditor key={editor.pinId ?? 'new'} chatId={editor.chatId} pin={pin} close={close} />}
      </DialogContent>
    </Dialog>
  )
}

function PinEditor({ chatId, pin, close }: { chatId: string; pin: Pin | undefined; close: () => void }) {
  const unpin = useStore((s) => s.unpin)
  const [name, setName] = useState(pin?.name ?? '')
  const [text, setText] = useState(pin?.text ?? '')
  const field = useRef<HTMLTextAreaElement>(null)
  const secrets = useSecretsBeforeSave('the pin', { chatId, field })
  const save = (): void => {
    if (!text.trim()) return
    secrets.attempt(text, (text) => {
      if (pin) {
        if (name !== pin.name || text !== pin.text) reportErrors(api.pins.update(pin.id, { name, text }))
      } else reportErrors(api.pins.add(chatId, { name: name || 'Note', text, messageId: null }))
      close()
    })
  }
  return (
    <>
      <DialogHeader className="text-left">
        <DialogTitle className="text-base">{pin ? 'Pinned' : 'Pin a note'}</DialogTitle>
        <DialogDescription>
          Goes with every message in this chat, in the system prompt, so it’s never summarised away.
          {pin?.messageId && ' A copy of a message: editing it here leaves the message as it was.'}
        </DialogDescription>
      </DialogHeader>
      <Input aria-label="Name" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
      <Textarea
        ref={field}
        autoFocus
        aria-label="Pinned text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.metaKey) {
            e.preventDefault()
            save()
          }
        }}
        placeholder="e.g. We’re on Postgres 16 and Node 24. Answer in British English."
        className="max-h-[50vh] min-h-32 text-sm"
      />
      <SaveSecretsBar stop={secrets.stop} />
      <DialogFooter className="flex-row justify-end">
        {pin && (
          <Button
            variant="ghost"
            className="mr-auto"
            onClick={() => {
              reportErrors(unpin(pin))
              close()
            }}
          >
            Unpin
          </Button>
        )}
        <Button variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button onClick={save} disabled={!text.trim()}>
          {pin ? 'Save' : 'Pin'}
        </Button>
      </DialogFooter>
    </>
  )
}
