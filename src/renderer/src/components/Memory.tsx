import { useRef, useState } from 'react'
import { PlusIcon, Trash2Icon } from 'lucide-react'
import { memoryTokens } from '@shared/memory'
import type { Memory } from '@shared/types'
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
import { useStore } from '@/lib/store'
import { Row, Section } from './SettingsParts'
import { SaveSecretsBar } from './SecretsBar'

/** ⌘K's "Remember…", and Remember on a message: write (or trim) a fact to keep. */
export function RememberDialog() {
  const remembering = useStore((s) => s.remembering)
  const setRemembering = useStore((s) => s.setRemembering)
  const close = (): void => {
    setRemembering(null)
    useStore.getState().focusComposer()
  }
  return (
    <Dialog open={!!remembering} onOpenChange={(open) => !open && close()}>
      {/* The theme's background lets the window's blur through, so the dialog uses the popover's. */}
      <DialogContent className="gap-3 bg-popover p-4 sm:max-w-lg">
        {remembering && <RememberEditor start={remembering.text} close={close} />}
      </DialogContent>
    </Dialog>
  )
}

function RememberEditor({ start, close }: { start: string; close: () => void }) {
  const [text, setText] = useState(start)
  const field = useRef<HTMLTextAreaElement>(null)
  const secrets = useSecretsBeforeSave('the fact', { field })
  const save = (): void => {
    if (!text.trim()) return
    secrets.attempt(text, (text) => {
      reportErrors(api.memory.add(text))
      close()
    })
  }
  return (
    <>
      <DialogHeader className="text-left">
        <DialogTitle className="text-base">Remember</DialogTitle>
        <DialogDescription>
          Sent with every chat from now on, unless you leave memory out of one. Short facts work best.
        </DialogDescription>
      </DialogHeader>
      <Textarea
        ref={field}
        autoFocus
        aria-label="Fact to remember"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.target.select()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.metaKey) {
            e.preventDefault()
            save()
          }
        }}
        placeholder="e.g. I use pnpm, not npm."
        className="max-h-[50vh] min-h-24 text-sm"
      />
      <SaveSecretsBar stop={secrets.stop} />
      <DialogFooter className="flex-row justify-end">
        <Button variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button onClick={save} disabled={!text.trim()}>
          Remember
        </Button>
      </DialogFooter>
    </>
  )
}

/** Settings → Memory: every fact, to edit or delete, and what they add to each request. */
export function MemorySettings() {
  const memories = useStore((s) => s.memories)
  const setRemembering = useStore((s) => s.setRemembering)
  return (
    <Section title="Memory">
      {memories.map((memory) => (
        <MemoryRow key={memory.id} memory={memory} />
      ))}
      <Row
        label={memories.length > 0 ? 'Add another' : 'Nothing remembered yet'}
        hint={
          memories.length > 0
            ? `About ${memoryTokens(memories).toLocaleString('en-US')} tokens with every request. Start a message with “remember” to add one.`
            : 'Facts sent with every chat. Start a message with “remember”, or use Remember on a message.'
        }
      >
        <Button size="md" variant="outline" onClick={() => setRemembering('')}>
          <PlusIcon /> Remember…
        </Button>
      </Row>
    </Section>
  )
}

/** One fact, edited in place: it saves when you leave the box. */
function MemoryRow({ memory }: { memory: Memory }) {
  const [text, setText] = useState(memory.text)
  const field = useRef<HTMLInputElement>(null)
  const secrets = useSecretsBeforeSave('the fact', { field })
  return (
    <div className="flex flex-wrap items-center gap-2 px-3.5 py-2">
      <Input
        ref={field}
        aria-label="Fact"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (!text.trim()) setText(memory.text)
          else if (text !== memory.text)
            secrets.attempt(text, (saved) => {
              setText(saved)
              reportErrors(api.memory.update(memory.id, saved))
            })
        }}
        className="h-control-md flex-1 text-sm"
      />
      <Button
        size="icon-md"
        variant="ghost"
        className="text-muted-foreground"
        aria-label={`Forget “${memory.text}”`}
        title={`Forget “${memory.text}”`}
        onClick={() => reportErrors(api.memory.delete(memory.id))}
      >
        <Trash2Icon className="size-3.5" />
      </Button>
      <SaveSecretsBar stop={secrets.stop} className="basis-full" />
    </div>
  )
}
