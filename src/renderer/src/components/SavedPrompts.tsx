import { useEffect, useRef, useState } from 'react'
import { ChevronRightIcon, PaperclipIcon, PlusIcon } from 'lucide-react'
import { toast } from 'sonner'
import { audioType } from '@shared/audio'
import { oneLine } from '@shared/format'
import { placeholdersIn } from '@shared/placeholders'
import type { AttachmentInput, AttachmentMeta, ModelRef, SavedPrompt, SavedPromptPatch } from '@shared/types'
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
import { audioToAttachment, fileToAttachment, type ChipWork } from '@/lib/attachments'
import { modelName, sameModel } from '@/lib/format'
import { useSecretsBeforeSave } from '@/lib/secrets'
import { useCanDescribe, useStore } from '@/lib/store'
import { AttachmentChip } from './AttachmentChip'
import { ModelRow } from './ModelPicker'
import { ReplyShapeEditor } from './ReplyShape'
import { ScheduleEditor } from './ScheduleEditor'
import { SaveSecretsBar } from './SecretsBar'
import { ConfirmButton, Row, Section } from './SettingsParts'
import { MenuButton } from './MenuButton'

/** Settings → Saved prompts: prompts you send often, each with its own model, system prompt and files. */
export function SavedPrompts() {
  const prompts = useStore((s) => s.prompts)
  // Opened from ⌘K's "Edit in Settings", with Settings showing already or not: that prompt's
  // editor shows, scrolled to.
  const toEdit = useStore((s) => s.promptToEdit)
  const [open, setOpen] = useState<string | null>(toEdit)
  if (toEdit && toEdit !== open) setOpen(toEdit)
  useEffect(() => {
    if (!toEdit || toEdit !== open) return
    useStore.getState().editPrompt(null)
    document.querySelector(`[data-prompt-id="${CSS.escape(open)}"]`)?.scrollIntoView({ block: 'center' })
  }, [toEdit, open])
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
        <Button size="md" variant="outline" onClick={create}>
          <PlusIcon /> New prompt
        </Button>
      </Row>
    </Section>
  )
}

function PromptRow({ prompt, onOpen }: { prompt: SavedPrompt; onOpen: () => void }) {
  const models = useStore((s) => s.models)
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
      className="flex items-center gap-3 px-3.5 py-2.5 text-left first:rounded-t-xl hover:bg-muted active:bg-pressed"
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

/** A saved file's ⋯: an image can be described (again) for models that can't see (6.37). */
function savedActions(a: AttachmentMeta) {
  const actions = attachmentActions(a, { id: a.id })
  if (a.kind === 'image')
    actions.menu.push({
      label: a.described ? 'Describe again' : 'Describe for models that can’t see',
      run: () => {
        const describing = toast.loading(`Describing ${a.name}…`)
        api.prompts.describeAttachment(a.id).then(
          () => toast(`Described ${a.name}. Models that can’t see read that in its place.`, { id: describing }),
          (error: Error) => toast.error(error.message, { id: describing }),
        )
      },
    })
  return actions
}

/** One prompt, open for editing. Each field saves when you leave it, as the rest of Settings does. */
function PromptEditor({ prompt, close }: { prompt: SavedPrompt; close: () => void }) {
  const custom = useStore((s) => s.settings?.systemPrompt ?? '')
  const [name, setName] = useState(prompt.name)
  const [text, setText] = useState(prompt.text)
  const [systemPrompt, setSystemPrompt] = useState(prompt.systemPrompt)
  const canDescribe = useCanDescribe()
  const systemField = useRef<HTMLTextAreaElement>(null)
  const secrets = useSecretsBeforeSave('the prompt’s system prompt', { field: systemField })
  const fileInput = useRef<HTMLInputElement>(null)
  // Audio being transcribed or an image being described, by a key of its own, shown as a waiting
  // chip until it's saved.
  const [adding, setAdding] = useState<{ key: string; name: string; waiting: string }[]>([])
  // What × on each waiting chip stops (7.22), by its key.
  const working = useRef(new Map<string, AbortController>())
  /** Shows a waiting chip while `work` runs, and saves what it makes unless × removed the chip, which stops it. */
  const addWhile = async (
    name: string,
    waiting: string,
    work: (chip: Required<ChipWork>) => Promise<AttachmentInput>,
  ): Promise<void> => {
    const key = crypto.randomUUID()
    const stop = new AbortController()
    working.current.set(key, stop)
    setAdding((now) => [...now, { key, name, waiting }])
    try {
      const attachment = await work({
        signal: stop.signal,
        waiting: (text) => setAdding((now) => now.map((t) => (t.key === key ? { ...t, waiting: text } : t))),
      })
      // × on its chip meanwhile: it isn't saved. Work that couldn't stop (describing) was paid for.
      if (!stop.signal.aborted) await api.prompts.addAttachment(prompt.id, attachment)
    } catch (error) {
      if (!stop.signal.aborted) throw error
    } finally {
      working.current.delete(key)
      setAdding((now) => now.filter((t) => t.key !== key))
    }
  }

  const update = (patch: SavedPromptPatch): void => reportErrors(api.prompts.update(prompt.id, patch))
  /**
   * Audio is transcribed once, now, and saved with its transcript, so running the prompt doesn't
   * pay to transcribe it again. Logged in Usage with no chat.
   */
  const addAudio = (file: File): Promise<void> =>
    addWhile(file.name, 'Transcribing…', (chip) => audioToAttachment(file, null, chip))
  /**
   * An image is described once, now, for models that can't see (6.37), so a run on one of them
   * reads the description, as it does in a chat (6.29). With no model that can see, it's saved as
   * it is, without trying (12.10).
   */
  const addImage = (image: AttachmentInput): Promise<void> =>
    !canDescribe
      ? addWhile(image.name, 'Adding…', async () => image)
      : addWhile(image.name, 'Describing…', async () => {
          try {
            return { ...image, description: await api.attachments.describeImage(image.mediaType, image.data, '') }
          } catch (error) {
            toast.error(`${image.name} is saved without a description. ${(error as Error).message}`)
            return image
          }
        })
  const addFiles = async (files: Iterable<File>): Promise<void> => {
    for (const file of files) {
      try {
        if (audioType(file.name)) await addAudio(file)
        else {
          const attachment = await fileToAttachment(file)
          await (attachment.kind === 'image' ? addImage(attachment) : api.prompts.addAttachment(prompt.id, attachment))
        }
      } catch (error) {
        toast.error((error as Error).message)
      }
    }
  }

  return (
    <div data-prompt-id={prompt.id} className="flex flex-col gap-3 px-3.5 py-3">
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
        {'{{selection}}'} is where selected text goes (Act on selected text; it goes at the end without one).{' '}
        {'{{clipboard}}'} and {'{{date}}'} are filled in when it runs.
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
            ref={systemField}
            aria-label="System prompt"
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            onBlur={() =>
              systemPrompt !== prompt.systemPrompt &&
              secrets.attempt(systemPrompt, (saved) => {
                setSystemPrompt(saved)
                update({ systemPrompt: saved })
              })
            }
            placeholder="None: the model gets no instructions."
            className="min-h-20 text-sm"
          />
        )}
        <SaveSecretsBar stop={secrets.stop} />
      </div>

      <ReplyShapeEditor shape={prompt.shape} onChange={(shape) => update({ shape })} />

      <ScheduleEditor
        schedule={prompt.schedule}
        usesClipboard={placeholdersIn(prompt.text).has('clipboard')}
        onChange={(schedule) => update({ schedule })}
      />

      <div className="flex flex-wrap items-center gap-1.5">
        {prompt.attachments.map((a) => (
          <AttachmentChip
            key={a.id}
            size="sm"
            name={a.name}
            imageUrl={a.kind === 'image' ? `pockagent-attachment://${a.id}` : undefined}
            {...(a.audio ? { audio: a.audio } : {})}
            described={a.described}
            actions={savedActions(a)}
            onRemove={() => reportErrors(api.prompts.removeAttachment(a.id))}
          />
        ))}
        {adding.map((t) => (
          <AttachmentChip
            key={t.key}
            size="sm"
            name={t.name}
            waiting={t.waiting}
            onRemove={() => {
              working.current.get(t.key)?.abort()
              setAdding((now) => now.filter((other) => other.key !== t.key))
            }}
          />
        ))}
        <Button size="md" variant="ghost" className="text-muted-foreground" onClick={() => fileInput.current?.click()}>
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
        <Button size="md" variant="outline" onClick={close}>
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
  only,
}: {
  value: ModelRef | null
  onChange: (model: ModelRef | null) => void
  none?: string
  /** Lists only these providers' models: hand-offs' leaves out the harnesses. */
  only?: (providerId: string) => boolean
}) {
  const connected = useStore((s) => s.providers).filter((p) => p.connected && (!only || only(p.id)))
  // Named from every model, so one you've since left out of the pickers still shows its name (7.24).
  const models = useStore((s) => s.models)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <MenuButton>{value ? modelName(models, value) : none}</MenuButton>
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
