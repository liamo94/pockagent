import type { ReactNode } from 'react'
import {
  BrainIcon,
  FolderIcon,
  GlobeIcon,
  MessageSquarePlusIcon,
  PencilIcon,
  PinIcon,
  ScalingIcon,
  SparklesIcon,
  TimerIcon,
} from 'lucide-react'
import { typedArgument, typedAsk, type ArgumentCommand } from '@shared/command-args'
import { typedWindowSize, windowSizeName } from '@shared/window-size'
import { commandNames } from '@shared/commands'
import { pickKey } from '@shared/frecency'
import { modelName } from '@shared/model-ref'
import { siteOf, typedUrl } from '@shared/pages'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { addLink } from '@/lib/attach'
import { askInNewChat, linkTypedFolder, pinText, rememberText, startInBackground } from '@/lib/ask'
import { useCommandContext } from '@/lib/commands'
import { useCurrentChat, useStore } from '@/lib/store'
import { ActionsHint } from './actions'
import type { PageProps } from './pages'
import { usePickRank } from './picks'

/**
 * Typed arguments in ⌘K (8.15e): pages for commands that take what you type, and the rows that
 * run one straight from the search ("rename Tax notes") or ask what you typed ("Ask: …").
 */

/** On the highlighted row of a command that takes text: Tab makes it a chip to type into. */
export function TabHint() {
  return <span className="hidden shrink-0 text-xs text-muted-foreground [[data-selected=true]_&]:inline">⇥</span>
}

/** One row that runs `run` with what's typed, or nothing while there's nothing to run it with. */
function Run({ value, icon, children, run }: { value: string; icon: ReactNode; children: ReactNode; run: () => void }) {
  return (
    <CommandItem value={value} onSelect={run}>
      {icon}
      <span className="truncate">{children}</span>
    </CommandItem>
  )
}

/** Remember ›: keeps what you type as a memory fact. */
export function RememberPage({ query, close }: PageProps) {
  const text = query.trim()
  if (!text) return null
  return (
    <CommandGroup heading="Remember">
      <Run value="remember" icon={<BrainIcon />} run={() => close(() => reportErrors(rememberText(text)))}>
        Remember “{text}”
      </Run>
    </CommandGroup>
  )
}

/** Pin note ›: pins what you type to the chat on screen. */
export function PinNotePage({ query, close }: PageProps) {
  const chat = useCurrentChat()
  const text = query.trim()
  if (!text || !chat) return null
  return (
    <CommandGroup heading="Pin note">
      <Run value="pin-note" icon={<PinIcon />} run={() => close(() => reportErrors(pinText(text)))}>
        Pin “{text}” to this chat
      </Run>
    </CommandGroup>
  )
}

/** In the background ›: what you type, as a background task (9.14) in a new chat. */
export function TaskPage({ query, close }: PageProps) {
  const text = query.trim()
  if (!text) return null
  return (
    <CommandGroup heading="In the background">
      <Run value="background-task" icon={<TimerIcon />} run={() => close(() => reportErrors(startInBackground(text)))}>
        Do “{text}” in the background
      </Run>
    </CommandGroup>
  )
}

/** Ask <model> ›: what you type, as a new chat on the model you pressed Tab on. */
export function AskModelPage({ query, close }: PageProps) {
  const model = useStore((s) => s.askModel)
  const models = useStore((s) => s.models)
  const text = query.trim()
  if (!text || !model) return null
  return (
    <CommandGroup heading={`Ask ${modelName(models, model)}`}>
      <Run value="ask-model" icon={<SparklesIcon />} run={() => close(() => reportErrors(askInNewChat(text, model)))}>
        Ask “{text}” in a new chat
      </Run>
    </CommandGroup>
  )
}

/**
 * At the top of ⌘K: a command run straight from what you typed after its name ("rename Tax
 * notes", "ask haiku what's a monad?"), when the search starts with one that applies.
 */
export function ArgumentRow({ query, close }: PageProps) {
  const chat = useCurrentChat()
  const models = useStore((s) => s.models)
  const providers = useStore((s) => s.providers)
  const connected = providers.filter((p) => p.connected).flatMap((p) => p.models)
  const rank = usePickRank()
  const asked = typedAsk(query, connected, (m) => rank(pickKey.model(m)))
  const ctx = useCommandContext()
  const typed = typedArgument(query, commandNames(ctx))
  // "size 60%", "size large" (12.17).
  const sized = typedWindowSize(query)
  const row = sized ? (
    <Run value="argument:window-size" icon={<ScalingIcon />} run={() => close(() => api.window.resize(sized))}>
      Window size: {windowSizeName(sized)}
    </Run>
  ) : asked ? (
    <Run
      // Names the model, so Tab carries the same one over.
      value={`argument:ask/${asked.model.providerId}/${asked.model.modelId}`}
      icon={<SparklesIcon />}
      run={() => close(() => reportErrors(askInNewChat(asked.text, asked.model)))}
    >
      Ask {modelName(models, asked.model)}: “{asked.text}”
    </Run>
  ) : typed ? (
    argumentRow(typed.id, typed.text, !!chat, close)
  ) : null
  if (!row) return null
  return <CommandGroup heading="Run">{row}</CommandGroup>
}

function argumentRow(id: ArgumentCommand, text: string, chatOpen: boolean, close: PageProps['close']): ReactNode {
  const value = `argument:${id}`
  switch (id) {
    case 'rename-chat': {
      const chatId = useStore.getState().currentChatId
      if (!chatOpen || !chatId) return null
      return (
        <Run value={value} icon={<PencilIcon />} run={() => close(() => reportErrors(api.chats.rename(chatId, text)))}>
          Rename chat to “{text}”
        </Run>
      )
    }
    case 'remember':
      return (
        <Run value={value} icon={<BrainIcon />} run={() => close(() => reportErrors(rememberText(text)))}>
          Remember “{text}”
        </Run>
      )
    case 'background-task':
      return (
        <Run value={value} icon={<TimerIcon />} run={() => close(() => reportErrors(startInBackground(text)))}>
          Do “{text}” in the background
        </Run>
      )
    case 'pin-note':
      if (!chatOpen) return null
      return (
        <Run value={value} icon={<PinIcon />} run={() => close(() => reportErrors(pinText(text)))}>
          Pin “{text}” to this chat
        </Run>
      )
    case 'attach-page': {
      const link = typedUrl(text)
      if (!link) return null
      return (
        <Run
          value={value}
          icon={<GlobeIcon />}
          run={() => close(() => void addLink(link, useStore.getState().currentChatId))}
        >
          Attach the page from {siteOf(link)}
        </Run>
      )
    }
    case 'link-folder':
      return (
        <Run value={value} icon={<FolderIcon />} run={() => close(() => reportErrors(linkTypedFolder(text)))}>
          Link folder {text}
        </Run>
      )
  }
}

/**
 * The last row once you've typed (8.15e): what you typed, asked as a new chat on your default
 * model. ⌘↩ offers a quick answer, or asking it in the chat on screen. When nothing else matches
 * it's the only row, so ↩ asks.
 */
export function AskRow({ query, close }: PageProps) {
  const text = query.trim()
  if (!text) return null
  return (
    <CommandGroup heading="Ask">
      <CommandItem value={`ask:${text}`} onSelect={() => close(() => reportErrors(askInNewChat(text)))}>
        <MessageSquarePlusIcon />
        <span className="min-w-0 flex-1 truncate">Ask: {text}</span>
        <ActionsHint />
      </CommandItem>
    </CommandGroup>
  )
}
