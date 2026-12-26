import { useEffect, useState, type ReactNode } from 'react'
import { FolderIcon } from 'lucide-react'
import { chatPlace } from '@shared/chat-filter'
import { folderName, shortPath } from '@shared/folders'
import { messageText } from '@shared/message-parts'
import { formatPrice } from '@shared/pricing'
import { thinkingName } from '@shared/reasoning'
import type { Message, ModelInfo } from '@shared/types'
import { commandLabel, findCommand } from '@shared/commands'
import { api } from '@/lib/api'
import { useCommandContext } from '@/lib/commands'
import { formatShortcut, formatTokens, modelName, timeAgo } from '@/lib/format'
import { useStore } from '@/lib/store'
import { ProviderLogo, useProviderLogo } from '../ProviderLogo'

/**
 * ⌘K's preview (8.15g), beside the list in the expanded window: the highlighted chat's last few
 * messages, a model's price and limits, a saved prompt's or persona's text. `value` is the row's
 * (`chat:<id>`, `model:…`, `prompt:<id>`, `persona:<id>`), and a command's name, keys and the
 * other words that find it (`command:<id>`, 12.11), so the pane isn't empty for most rows.
 */
export function Preview({ value }: { value: string }) {
  const at = value.indexOf(':')
  const kind = value.slice(0, at)
  const id = value.slice(at + 1)
  const body =
    kind === 'chat' ? (
      <ChatPreview id={id} />
    ) : kind === 'model' ? (
      <ModelPreview value={id} />
    ) : kind === 'prompt' ? (
      <PromptPreview id={id} />
    ) : kind === 'persona' ? (
      <PersonaPreview id={id} />
    ) : kind === 'command' ? (
      <CommandPreview id={id} />
    ) : kind === 'folder-here' ? (
      <LinkHerePreview path={id} />
    ) : kind === 'folder' || kind === 'folder-into' || kind === 'folder-recent' ? (
      <FolderPreview path={id} />
    ) : null
  return (
    <aside
      className="hidden max-h-[300px] w-72 shrink-0 overflow-y-auto border-l bg-foreground/[0.015] p-4 text-xs sm:block"
      aria-label="Preview"
    >
      {body}
    </aside>
  )
}

function Title({ children, about }: { children: ReactNode; about?: ReactNode }) {
  return (
    <div className="mb-3">
      <div className="text-sm font-semibold">{children}</div>
      {about && <div className="text-muted-foreground">{about}</div>}
    </div>
  )
}

/** A label and its value in two columns, the value from the left so a long one wraps under itself. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr] gap-2 py-0.5">
      <span className="text-muted-foreground">{label}</span>
      <span>{children}</span>
    </div>
  )
}

/** Clamped text: a prompt's, a message's. */
const Text = ({ children, lines = 4 }: { children: string; lines?: number }) => (
  <p
    className="whitespace-pre-wrap break-words"
    style={{ display: '-webkit-box', WebkitLineClamp: lines, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
  >
    {children}
  </p>
)

/** How long a chat row stays highlighted before its messages are fetched, so arrowing past one doesn't. */
const FETCH_AFTER_MS = 100

/**
 * A chat's last few messages, or a search hit's message (`<chat>@<message>`) and the one after it.
 * A chat you've opened has them loaded; another's are fetched once you stop on its row.
 */
function ChatPreview({ id }: { id: string }) {
  const [chatId, hit] = id.split('@')
  const chat = useStore((s) => s.chats.find((c) => c.id === chatId))
  const opened = useStore((s) => (chatId ? s.messages[chatId] : undefined))
  const projects = useStore((s) => s.projects)
  const models = useStore((s) => s.models)
  const logo = useProviderLogo(chat?.model.providerId)
  const [loaded, setLoaded] = useState<{ chatId: string; messages: Message[] } | null>(null)
  useEffect(() => {
    if (!chatId || opened) return
    let current = true
    const timer = setTimeout(() => {
      api.messages.list(chatId).then(
        (messages) => current && setLoaded({ chatId, messages }),
        () => {},
      )
    }, FETCH_AFTER_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [chatId, opened])
  if (!chat) return null
  const messages = (opened ?? (loaded && loaded.chatId === chatId ? loaded.messages : [])).filter(
    (m) => m.role !== 'summary',
  )
  const from = hit ? messages.findIndex((m) => m.id === hit) : -1
  const shown = from >= 0 ? messages.slice(from, from + 2) : messages.slice(-4)
  const place = chatPlace(chat, projects)
  return (
    <>
      <Title
        about={
          <span className="flex min-w-0 items-center gap-1.5">
            <ProviderLogo logo={logo} className="size-3" />
            <span className="truncate">
              {[place?.name, modelName(models, chat.model), timeAgo(chat.lastActiveAt)].filter(Boolean).join(' · ')}
            </span>
          </span>
        }
      >
        {chat.title}
      </Title>
      <div className="flex flex-col gap-2">
        {shown.map((m) => (
          // The message the search found: a card with the brand's thin bar, as the highlighted row
          // has. A red wash read as muddy in dark (Liam, 22 Dec).
          <div
            key={m.id}
            className={m.id === hit ? 'rounded-md border-l-[3px] border-brand bg-muted py-1.5 pr-2 pl-2.5' : 'px-0.5'}
          >
            <div className="mb-0.5 text-[0.6875rem] font-semibold tracking-wider text-muted-foreground uppercase">
              {m.role === 'user' ? 'You' : 'Reply'}
            </div>
            <Text>{messageText(m) || '(attachments)'}</Text>
          </div>
        ))}
      </div>
    </>
  )
}

/** A command: its name, its keys in the window and anywhere, the other words that find it, and why it's dimmed. */
function CommandPreview({ id }: { id: string }) {
  const ctx = useCommandContext()
  const keys = useStore((s) => s.settings?.windowShortcuts[id])
  const global = useStore((s) => (s.settings?.shortcuts as Record<string, string> | undefined)?.[id])
  const command = findCommand(id)
  if (!command) return null
  const why = command.when && !command.when(ctx) ? command.why?.(ctx) : null
  return (
    <>
      <Title about={why ? `Not now: ${why}` : undefined}>{commandLabel(command, ctx)}</Title>
      {keys && <Fact label="In pockagent">{formatShortcut(keys)}</Fact>}
      {global && <Fact label="Anywhere">{formatShortcut(global)}</Fact>}
      {command.aliases?.length ? <Fact label="Also found by">{command.aliases.join(', ')}</Fact> : null}
      {!keys && !global && <p className="mt-2 text-muted-foreground">No shortcut: set one in Settings → Shortcuts.</p>}
    </>
  )
}

/** What a model costs and can do. */
function ModelPreview({ value }: { value: string }) {
  const model = useStore((s) => s.models.find((m) => `${m.providerId}/${m.modelId}` === value))
  const provider = useStore((s) => s.providers.find((p) => p.id === model?.providerId))
  if (!model) return null
  const can = (has: boolean | undefined): string => (has ? 'Yes' : 'No')
  return (
    <>
      <Title
        about={
          <span className="flex items-center gap-1.5">
            <ProviderLogo logo={provider?.logo} className="size-3" />
            {provider?.name}
          </span>
        }
      >
        {model.name}
      </Title>
      <Fact label="Costs">{billing(model)}</Fact>
      {model.limits && (
        <Fact label={model.limits.input ? 'Reads' : 'Context'}>
          {formatTokens(model.limits.input ?? model.limits.context)} tokens
        </Fact>
      )}
      {model.limits?.output && <Fact label="Replies">Up to {formatTokens(model.limits.output)} tokens</Fact>}
      <Fact label="Thinks">{can(model.capabilities?.reasoning)}</Fact>
      <Fact label="Sees images">{can(model.capabilities?.vision)}</Fact>
      <Fact label="Reads PDFs">{can(model.capabilities?.pdf)}</Fact>
      {model.about && <p className="mt-2 text-muted-foreground">{model.about}</p>}
    </>
  )
}

const billing = (model: ModelInfo): string =>
  model.billing === 'plan'
    ? 'Your plan'
    : model.billing === 'local'
      ? 'Free, on this Mac'
      : model.price
        ? formatPrice(model.price)
        : 'Price unknown'

/** A saved prompt's text and what it runs with. */
function PromptPreview({ id }: { id: string }) {
  const prompt = useStore((s) => s.prompts.find((p) => p.id === id))
  const models = useStore((s) => s.models)
  if (!prompt) return null
  return (
    <>
      <Title>{prompt.name}</Title>
      <Text lines={12}>{prompt.text || '(no text)'}</Text>
      <div className="mt-2">
        {prompt.model && <Fact label="Model">{modelName(models, prompt.model)}</Fact>}
        {prompt.systemPrompt && <Fact label="System prompt">Its own</Fact>}
        {prompt.shape && <Fact label="Reply shape">{prompt.shape.fields.length} fields</Fact>}
        {prompt.attachments.length > 0 && <Fact label="Files">{prompt.attachments.map((a) => a.name).join(', ')}</Fact>}
      </div>
    </>
  )
}

/** A persona's system prompt, model and thinking. */
function PersonaPreview({ id }: { id: string }) {
  const persona = useStore((s) => s.personas.find((p) => p.id === id))
  const models = useStore((s) => s.models)
  if (!persona) return null
  return (
    <>
      <Title>{persona.name}</Title>
      <Text lines={12}>{persona.systemPrompt || '(no system prompt)'}</Text>
      <div className="mt-2">
        {persona.model && <Fact label="Model">{modelName(models, persona.model)}</Fact>}
        {persona.reasoning && <Fact label="Thinking">{thinkingName(persona.reasoning)}</Fact>}
      </div>
    </>
  )
}

/**
 * What linking the folder you're in does, rather than its folders again: they're the list beside it
 * (the review of Liam's list).
 */
function LinkHerePreview({ path }: { path: string }) {
  const home = useStore((s) => s.home)
  return (
    <>
      <Title about={shortPath(path, home)}>Link {folderName(path)}</Title>
      <p className="text-muted-foreground">
        It becomes the chat's project: @ paths and ! commands start here, and the model is told its name and the names
        of the files near its top.
      </p>
    </>
  )
}

/** What's in a folder in Link folder… (Liam's list), as Finder's next column would show it. */
function FolderPreview({ path }: { path: string }) {
  const home = useStore((s) => s.home)
  const [inside, setInside] = useState<{ path: string; folders: string[] } | null>(null)
  useEffect(() => {
    let current = true
    void api.folders.browse(path, null).then(
      (found) =>
        current && setInside(found ? { path, folders: found.folders.filter((n) => !n.startsWith('.')) } : null),
      () => current && setInside(null),
    )
    return () => {
      current = false
    }
  }, [path])
  if (inside?.path !== path) return null
  const shown = inside.folders.slice(0, PREVIEW_FOLDERS)
  return (
    <>
      <Title about={shortPath(path, home)}>{folderName(path)}</Title>
      {shown.length === 0 ? (
        <div className="text-muted-foreground">No folders inside.</div>
      ) : (
        <ul className="space-y-1">
          {shown.map((name) => (
            <li key={name} className="flex items-center gap-1.5 truncate">
              <FolderIcon className="size-3 shrink-0 text-muted-foreground" />
              {name}
            </li>
          ))}
          {inside.folders.length > shown.length && (
            <li className="text-muted-foreground">and {inside.folders.length - shown.length} more</li>
          )}
        </ul>
      )}
    </>
  )
}

/** How many folders the preview lists. */
const PREVIEW_FOLDERS = 14
