import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import {
  ClipboardCopyIcon,
  DownloadIcon,
  FileTextIcon,
  MessageSquareIcon,
  MessagesSquareIcon,
  NotebookTextIcon,
} from 'lucide-react'
import { EDITORS } from '@shared/editors'
import { fuzzySort } from '@shared/fuzzy'
import type { ChatPart } from '@shared/markdown'
import type { Message } from '@shared/types'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api } from '@/lib/api'
import { copyText } from '@/lib/commands'
import { useCurrentChat, useCurrentMessages, useStore } from '@/lib/store'
import type { PageProps } from './pages'

interface Choice {
  id: string
  name: string
  part: ChatPart
}

/** What can be exported: the message selected with ⌥↑, the last reply, and the whole chat. */
function partChoices(messages: Message[], selectedId: string | null): Choice[] {
  const choices: Choice[] = []
  const selected = messages.find((m) => m.id === selectedId)
  const lastReply = messages.findLast((m) => m.role === 'assistant')
  const message = (m: Message, which: string): void => {
    if (m.role !== 'assistant') {
      choices.push({ id: which, name: `${which} message`, part: { kind: 'message', messageId: m.id, question: false } })
      return
    }
    choices.push(
      { id: `${which}-reply`, name: `${which} reply`, part: { kind: 'message', messageId: m.id, question: false } },
      {
        id: `${which}-asked`,
        name: `${which} reply with its question`,
        part: { kind: 'message', messageId: m.id, question: true },
      },
    )
  }
  if (selected) {
    message(selected, 'This')
    if (messages[0]?.id !== selected.id) {
      choices.push({
        id: 'from',
        name: 'Everything from this message on',
        part: { kind: 'from', messageId: selected.id },
      })
    }
  }
  if (lastReply && lastReply.id !== selected?.id) message(lastReply, 'The last')
  choices.push({ id: 'whole', name: 'The whole chat', part: { kind: 'whole' } })
  return choices
}

/**
 * Export… (11.10): what to export, then where. First the message selected with ⌥↑ (alone, with
 * its question if it's a reply, or everything from it on), the last reply and the whole chat; then
 * copy it as Markdown, save it as a file, open it in the app Settings picks for Markdown, or save
 * it to the vault (11.11).
 */
export function ExportPage({ query, close, setQuery, setStep }: PageProps) {
  const chat = useCurrentChat()
  const messages = useCurrentMessages()
  // The message whose ⋯ opened it, else the one selected with ⌥↑, as it was when it opened.
  const [selectedId] = useState(() => {
    const s = useStore.getState()
    return s.palette?.messageId ?? s.selectedMessageId
  })
  const editor = useStore((s) => s.settings?.editor ?? 'default')
  const vault = useStore((s) => !!s.settings?.vaultFolder)
  const [picked, setPicked] = useState<Choice | null>(null)
  // Where is a second step: Backspace goes back to what.
  useEffect(() => {
    setStep?.(picked ? { placeholder: 'Export it where?', back: () => setPicked(null) } : null)
  }, [picked, setStep])
  if (!chat) return null

  if (!picked) {
    return (
      <CommandGroup heading="Export">
        {fuzzySort(partChoices(messages, selectedId), query, (c) => c.name).map((choice) => (
          <CommandItem
            key={choice.id}
            value={`export:${choice.id}`}
            onSelect={() => {
              setPicked(choice)
              setQuery('')
            }}
          >
            {choice.part.kind === 'message' ? <MessageSquareIcon /> : <MessagesSquareIcon />}
            <span className="truncate">{choice.name}</span>
          </CommandItem>
        ))}
      </CommandGroup>
    )
  }

  const { part } = picked
  const failed = (error: Error): void => void toast.error(error.message)
  const where = [
    {
      id: 'copy',
      name: 'Copy as Markdown',
      icon: <ClipboardCopyIcon />,
      run: () => void api.chats.markdown(chat.id, part).then((md) => copyText(md, 'Copied as Markdown.'), failed),
    },
    {
      id: 'save',
      name: 'Save as a Markdown file…',
      icon: <DownloadIcon />,
      run: () => void api.chats.export(chat.id, part).then((name) => name && toast(`Saved ${name}.`), failed),
    },
    {
      id: 'open',
      name: editor === 'default' ? 'Open in your Markdown app' : `Open in ${EDITORS[editor].name}`,
      icon: <FileTextIcon />,
      run: () => void api.chats.openInEditor(chat.id, part).then((error) => error && toast.error(error), failed),
    },
    {
      id: 'vault',
      // The first save asks where the vault is (11.11).
      name: vault ? 'Save to your vault' : 'Save to a vault…',
      icon: <NotebookTextIcon />,
      run: () =>
        void api.vault.save(chat.id, part).then(
          (name) =>
            name &&
            toast(`Saved ${name} to your vault.`, {
              action: {
                label: 'Open',
                onClick: () => void api.vault.open(name).then((error) => error && toast.error(error), failed),
              },
            }),
          failed,
        ),
    },
  ]
  return (
    <CommandGroup heading={`Export ${picked.name.charAt(0).toLowerCase()}${picked.name.slice(1)}`}>
      {fuzzySort(where, query, (w) => w.name).map((w) => (
        <CommandItem key={w.id} value={`export-to:${w.id}`} onSelect={() => close(w.run)}>
          {w.icon}
          <span className="truncate">{w.name}</span>
        </CommandItem>
      ))}
    </CommandGroup>
  )
}
