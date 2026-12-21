import { useEffect, useState, type ReactNode } from 'react'
import {
  BrainIcon,
  HashIcon,
  MessageSquarePlusIcon,
  MessagesSquareIcon,
  ScanSearchIcon,
  ScrollTextIcon,
  ShrinkIcon,
} from 'lucide-react'
import { providerKind } from '@shared/accounts'
import { cacheWarmth } from '@shared/cache-warmth'
import { chatInfoGroups } from '@shared/chat-info'
import { commandApplies, findCommand, type CommandId } from '@shared/commands'
import { fuzzySort } from '@shared/fuzzy'
import { pdfPageLimit } from '@shared/pdf'
import type { ChatInfo } from '@shared/types'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { runFromPalette, sendPdfAsText, useCommandContext } from '@/lib/commands'
import { useCurrentMessages, useCurrentModelInfo, useStore } from '@/lib/store'

/** Things to do about what Chat info shows. */
const ACTIONS: { id: CommandId; title: string; icon: ReactNode }[] = [
  { id: 'open-inspector', title: 'Open inspector', icon: <ScanSearchIcon /> },
  { id: 'compact-chat', title: 'Compact chat', icon: <ShrinkIcon /> },
  { id: 'move-to-new-chat', title: 'Move to a new chat', icon: <MessageSquarePlusIcon /> },
  { id: 'edit-system-prompt', title: 'System prompt…', icon: <ScrollTextIcon /> },
  { id: 'toggle-chat-memory', title: 'Leave memory out of this chat', icon: <BrainIcon /> },
]

/** ⌘K's "Chat info…" page: the chat's model and dates, where its tokens go, and what it has cost. */
export function ChatInfoPage({ query, close }: { query: string; close: (then: () => void) => void }) {
  const ctx = useCommandContext()
  const messages = useCurrentMessages()
  const ttl = useStore((s) => s.settings?.cacheTtl ?? '1h')
  const linkedFrom = useStore((s) => (s.currentChatId ? s.linkedFrom[s.currentChatId] : undefined))
  const modelInfo = useCurrentModelInfo()
  // An API key's chat says which key it bills (8.16a), and a Claude Code chat which login (8.16b).
  const keyed = useStore((s) =>
    s.providers.some(
      (p) =>
        (p.auth === 'api-key' || (p.auth === 'cli' && !!p.logins)) &&
        p.id === providerKind(ctx.chat?.model.providerId ?? ''),
    ),
  )
  const chat = ctx.chat
  const [info, setInfo] = useState<{ chatId: string; info: ChatInfo | null } | null>(null)
  // Asked again when a message is added, or a reply finishes, not on every word of one.
  const last = messages.at(-1)
  const version = `${messages.length}:${last?.id}:${last?.status}`

  const chatId = chat?.id
  // The provider's count of the next request, for the chat as it was when you asked.
  const key = `${chatId}:${version}`
  const [exact, setExact] = useState<{ key: string; tokens: number | null } | null>(null)
  const counting = exact?.key === key && exact.tokens === null
  useEffect(() => {
    if (!chatId) return
    let current = true
    api.chats.info(chatId).then(
      (result) => current && setInfo({ chatId, info: result }),
      () => {
        // The estimate rows stay empty; the rest doesn't need main.
      },
    )
    return () => {
      current = false
    }
  }, [chatId, version])

  if (!chat) return null
  const groups = chatInfoGroups({
    chat,
    messages,
    modelName: ctx.modelName ?? chat.model.modelId,
    ...(keyed && ctx.providerName ? { account: ctx.providerName } : {}),
    ...(ctx.project ? { project: ctx.project.name } : {}),
    info: info?.chatId === chat.id ? info.info : null,
    exact: exact?.key === key ? exact.tokens : null,
    pdfPages: pdfPageLimit(modelInfo ?? undefined),
    warmth: cacheWarmth(chat, messages, ttl),
    ...(modelInfo?.price ? { price: modelInfo.price } : {}),
  })
  const canCount = info?.chatId === chat.id && info.info?.canCount && exact?.key !== key
  const count = (): void => {
    setExact({ key, tokens: null })
    reportErrors(
      api.chats.countTokens(chat.id).then(
        // Null only if the provider stopped being able to count since; then the button comes back.
        (tokens) => setExact((now) => (now?.key !== key ? now : tokens === null ? null : { key, tokens })),
        (error: Error) => {
          setExact(null)
          throw error
        },
      ),
    )
  }
  const actions = fuzzySort(
    ACTIONS.filter((a) => commandApplies(findCommand(a.id)!, ctx)),
    query,
    (a) => a.title,
  )
  // The chats whose messages link this one in (8.4), each opening it.
  const linking = fuzzySort(linkedFrom ?? [], query, (c) => c.title)

  return (
    <>
      {groups.map(({ heading, rows }) => {
        const shown = fuzzySort(rows, query, (r) => r.label)
        return (
          shown.length > 0 && (
            <CommandGroup key={heading} heading={heading}>
              {shown.map((row) => (
                <CommandItem
                  key={row.id}
                  value={`${heading}:${row.id}`}
                  // A message's row goes to it; a PDF's switches it to its text.
                  onSelect={
                    row.messageId
                      ? () => close(() => useStore.getState().showMessage(row.messageId!))
                      : row.pdf
                        ? () => close(() => sendPdfAsText(row.pdf!, true, row.change!))
                        : undefined
                  }
                >
                  <div className="min-w-0 flex-1">
                    <div>{row.label}</div>
                    {row.hint && <div className="text-xs text-muted-foreground">{row.hint}</div>}
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{row.value}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )
        )
      })}
      {linking.length > 0 && (
        <CommandGroup heading="Linked from">
          {linking.map((c) => (
            <CommandItem
              key={c.id}
              value={`linked:${c.id}`}
              onSelect={() => close(() => void useStore.getState().openChat(c.id))}
            >
              <MessagesSquareIcon />
              <span className="truncate">{c.title}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      )}
      {(actions.length > 0 || canCount || counting) && (
        <CommandGroup>
          {(canCount || counting) && fuzzySort(['Count exactly'], query, (t) => t).length > 0 && (
            // Free: the provider counts the request without running it.
            <CommandItem value="action:count" disabled={counting} onSelect={count}>
              <HashIcon />
              {counting ? 'Counting…' : 'Count exactly'}
            </CommandItem>
          )}
          {actions.map((a) => (
            <CommandItem key={a.id} value={`action:${a.id}`} onSelect={() => close(() => runFromPalette(a.id))}>
              {a.icon}
              {findCommand(a.id)?.label?.(ctx) ?? a.title}
            </CommandItem>
          ))}
        </CommandGroup>
      )}
    </>
  )
}
