import { useRef, useState } from 'react'
import { ChevronRightIcon, PaperclipIcon, PlusIcon } from 'lucide-react'
import { toast } from 'sonner'
import { audioType } from '@shared/audio'
import { oneLine } from '@shared/format'
import type { ModelRef, SavedPrompt, SavedPromptPatch } from '@shared/types'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { api, reportErrors } from '@/lib/api'
import { attachmentActions } from '@/lib/attachment-actions'
import { audioToAttachment, fileToAttachment } from '@/lib/attachments'
import { modelName, sameModel } from '@/lib/format'
import { useStore } from '@/lib/store'
import { AttachmentChip } from './AttachmentChip'
import { ModelRow } from './ModelPicker'
import { ReplyShapeEditor } from './ReplyShape'
import { ConfirmButton, Row, Section } from './SettingsParts'

/** Settings → Saved prompts: prompts you send often, each with its own model, system prompt and files. */
export function SavedPrompts() {
  const prompts = useStore((s) => s.prompts)
  const [open, setOpen] = useState<string | null>(null)
  const create = (): void => reportErrors(api.prompts.create('New prompt').then((prompt) => setOpen(prompt.id)))

  return (
    <Section title="Saved prompts">
      {prompts.map((prompt) =>
        open === prompt.id ? (
          <PromptEditor key={prompt.id} prompt={prompt} close={() => setOpen(null)} />
        ) : (
          <PromptRow key={prompt.id} prompt={prompt} onOpen={() => setOpen(prompt.id)} />
        ),
      )}
      <Row
        label={prompts.length > 0 ? 'Add another' : 'No saved prompts yet'}
        hint="Things you ask often, with their own model, system prompt and files"
      >
        <Button size="sm" variant="outline" onClick={create}>
          <PlusIcon /> New prompt
        </Button>
      </Row>
    </Section>
  )
}

function PromptRow({ prompt, onOpen }: { prompt: SavedPrompt; onOpen: () => void }) {
  const models = useStore((s) => s.providers).flatMap((p) => p.models)
  const files = prompt.attachments.length
  const about = [
    prompt.model && modelName(models, prompt.model),
    prompt.systemPrompt !== null && 'its own system prompt',
    files > 0 && `${files} file${files === 1 ? '' : 's'}`,
    prompt.shape && 'a reply shape',
  ].filter(Boolean)
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex items-center gap-3 px-3.5 py-2.5 text-left first:rounded-t-xl hover:bg-accent/50"
    >
      <div className="min-w-0 flex-1">
        <div className="truncate">{prompt.name}</div>
        <div className="truncate text-xs text-muted-foreground">
          {[oneLine(prompt.text) || 'No text yet', ...about].join(' · ')}
        </div>
      </div>
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

/** One prompt, open for editing. Each field saves when you leave it, as the rest of Settings does. */
function PromptEditor({ prompt, close }: { prompt: SavedPrompt; close: () => void }) {
  const custom = useStore((s) => s.settings?.systemPrompt ?? '')
  const [name, setName] = useState(prompt.name)
  const [text, setText] = useState(prompt.text)
  const [systemPrompt, setSystemPrompt] = useState(prompt.systemPrompt)
  const fileInput = useRef<HTMLInputElement>(null)
  // Audio being transcribed, by a key of its own, shown as a waiting chip until it's saved.
  const [transcribing, setTranscribing] = useState<{ key: string; name: string }[]>([])
  const removed = useRef(new Set<string>())

  const update = (patch: SavedPromptPatch): void => reportErrors(api.prompts.update(prompt.id, patch))
  /**
   * Audio is transcribed once, now, and saved with its transcript, so running the prompt doesn't
   * pay to transcribe it again. Logged in Usage with no chat.
   */
  const addAudio = async (file: File): Promise<void> => {
    const key = crypto.randomUUID()
    setTranscribing((now) => [...now, { key, name: file.name }])
    try {
      const audio = await audioToAttachment(file, null)
      // × on its chip while it was transcribing: it isn't saved, though the transcript was paid for.
      if (!removed.current.has(key)) await api.prompts.addAttachment(prompt.id, audio)
    } finally {
      setTranscribing((now) => now.filter((t) => t.key !== key))
    }
  }
  const addFiles = async (files: Iterable<File>): Promise<void> => {
    for (const file of files) {
      try {
        if (audioType(file.name)) await addAudio(file)
        else await api.prompts.addAttachment(prompt.id, await fileToAttachment(file))
      } catch (error) {
        toast.error((error as Error).message)
      }
    }
  }

  return (
    <div className="flex flex-col gap-3 px-3.5 py-3">
      <Input
        autoFocus={prompt.text === ''}
        aria-label="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={() => name !== prompt.name && update({ name })}
        className="font-medium"
      />
      <Textarea
        aria-label="What it sends"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => text !== prompt.text && update({ text })}
        placeholder="What it sends, as your message. e.g. Review this code for bugs and anything unclear."
        className="min-h-24 text-sm"
      />
      <p className="-mt-1.5 text-xs text-muted-foreground">
        {'{{selection}}'} is where selected text goes (⌃⌥A; it goes at the end without one). {'{{clipboard}}'} and{' '}
        {'{{date}}'} are filled in when it runs.
      </p>

      <div className="flex items-center justify-between gap-4">
        <div>
          <div>Model</div>
          <div className="text-xs text-muted-foreground">Switches the chat to it</div>
        </div>
        <PromptModel value={prompt.model} onChange={(model) => update({ model })} />
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div>System prompt</div>
            <div className="text-xs text-muted-foreground">
              {systemPrompt === null
                ? 'Off: the chat keeps its own, or your custom instructions'
                : 'Becomes the chat’s own system prompt'}
            </div>
          </div>
          <Switch
            aria-label="Set the chat’s system prompt"
            checked={systemPrompt !== null}
            onCheckedChange={(on) => {
              // Turned on, it starts from your custom instructions, as the System prompt dialog does.
              const next = on ? custom : null
              setSystemPrompt(next)
              update({ systemPrompt: next })
            }}
          />
        </div>
        {systemPrompt !== null && (
          <Textarea
            aria-label="System prompt"
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            onBlur={() => systemPrompt !== prompt.systemPrompt && update({ systemPrompt })}
            placeholder="None: the model gets no instructions."
            className="min-h-20 text-sm"
          />
        )}
      </div>

      <ReplyShapeEditor shape={prompt.shape} onChange={(shape) => update({ shape })} />

      <div className="flex flex-wrap items-center gap-1.5">
        {prompt.attachments.map((a) => (
          <AttachmentChip
            key={a.id}
            size="sm"
            name={a.name}
            imageUrl={a.kind === 'image' ? `pockagent-attachment://${a.id}` : undefined}
            {...(a.audio ? { audio: a.audio } : {})}
            actions={attachmentActions(a, { id: a.id })}
            onRemove={() => reportErrors(api.prompts.removeAttachment(a.id))}
          />
        ))}
        {transcribing.map((t) => (
          <AttachmentChip
            key={t.key}
            size="sm"
            name={t.name}
            waiting="Transcribing…"
            onRemove={() => {
              removed.current.add(t.key)
              setTranscribing((now) => now.filter((other) => other.key !== t.key))
            }}
          />
        ))}
        <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => fileInput.current?.click()}>
          <PaperclipIcon /> Attach files
        </Button>
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            // A copy: clearing the input below empties its list while the files are still being read.
            void addFiles([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
      </div>

      <div className="flex items-center justify-between">
        <ConfirmButton
          label="Delete"
          confirm="Delete prompt?"
          onConfirm={() => reportErrors(api.prompts.delete(prompt.id))}
        />
        <Button size="sm" variant="outline" onClick={close}>
          Done
        </Button>
      </div>
    </div>
  )
}

/** The prompt's (or persona's) model, or the chat's own (`none` names that choice). */
export function PromptModel({
  value,
  onChange,
  none = 'The chat’s model',
}: {
  value: ModelRef | null
  onChange: (model: ModelRef | null) => void
  none?: string
}) {
  const connected = useStore((s) => s.providers).filter((p) => p.connected)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" className="max-w-48 truncate">
          {value
            ? modelName(
                connected.flatMap((p) => p.models),
                value,
              )
            : none}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[50vh] w-80 overflow-y-auto">
        <DropdownMenuItem onSelect={() => onChange(null)}>{none}</DropdownMenuItem>
        <DropdownMenuSeparator />
        {connected.map((p) => (
          <div key={p.id}>
            <DropdownMenuLabel className="text-xs text-muted-foreground">{p.name}</DropdownMenuLabel>
            {p.models.map((m) => (
              <DropdownMenuItem
                key={m.modelId}
                onSelect={() => onChange({ providerId: m.providerId, modelId: m.modelId })}
              >
                <ModelRow model={m} selected={sameModel(m, value)} />
              </DropdownMenuItem>
            ))}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
