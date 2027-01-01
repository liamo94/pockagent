import type { ReactNode } from 'react'
import { toast } from 'sonner'
import {
  CircleCheckIcon,
  CircleIcon,
  BookmarkIcon,
  BookmarkXIcon,
  BookTextIcon,
  BrainIcon,
  ClipboardPasteIcon,
  ClipboardTypeIcon,
  ColumnsIcon,
  CopyIcon,
  CornerDownLeftIcon,
  CpuIcon,
  FileTextIcon,
  GitForkIcon,
  MessageSquareIcon,
  PencilIcon,
  PencilLineIcon,
  PinIcon,
  RotateCcwIcon,
  ScrollTextIcon,
  SettingsIcon,
  SquareArrowOutUpRightIcon,
  BadgeCheckIcon,
  StarIcon,
  TagIcon,
  Trash2Icon,
  DownloadIcon,
  ZapIcon,
  AlarmClockIcon,
  AlarmClockOffIcon,
} from 'lucide-react'
import { currentMessages } from '@shared/command-context'
import { pickKey } from '@shared/frecency'
import { fuzzySort } from '@shared/fuzzy'
import { handoffApp } from '@shared/handoff'
import { settingEntry, settingKey } from '@shared/setting-entries'
import { rerunTarget, messageActions } from '@shared/message-actions'
import { messageText } from '@shared/message-parts'
import { modelName, starNumber } from '@shared/model-ref'
import { markdownToPlainText } from '@shared/plain-text'
import { structuredCopies } from '@shared/structured'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { startReply } from '@/lib/past-limit'
import { copyReply, copyText, deleteVersion, pasteBack, pasteReply } from '@/lib/commands'
import { sameModel } from '@/lib/format'
import { toggleStar } from '@/lib/starred'
import { useBusy, useCurrentModel, useStore } from '@/lib/store'
import { askInNewChat, askInThisChat, askQuickly } from '@/lib/ask'
import { flipSetting } from '@/lib/setting-actions'
import { continueOn, handoffName } from '@/lib/handoff'
import { rerunWith } from './model-pages'
import type { ActionTarget } from '@shared/palette-targets'
import type { PageProps } from './pages'

interface Action {
  id: string
  label: string
  icon: ReactNode
  run: () => void
}

/** What you can do with `target`, under a heading naming it, narrowed by the search. */
export function ActionsPage({ target, query, close }: PageProps & { target: ActionTarget }) {
  const found = useActions(target, close)
  if (!found) return null
  return (
    <CommandGroup heading={found.title}>
      {fuzzySort(found.actions, query, (a) => a.label).map((a) => (
        <CommandItem key={a.id} value={`action:${a.id}`} onSelect={a.run}>
          {a.icon}
          {a.label}
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

/** ⌘K's "Actions for selected message…" page. */
export function MessageActionsPage(props: PageProps) {
  const id = useStore((s) => s.selectedMessageId)
  return id ? <ActionsPage {...props} target={{ kind: 'message', id }} /> : null
}

function useActions(target: ActionTarget, close: PageProps['close']): { title: string; actions: Action[] } | null {
  const chats = useStore((s) => s.chats)
  const models = useStore((s) => s.models)
  const prompts = useStore((s) => s.prompts)
  const messages = useStore(currentMessages)
  const selectedId = useStore((s) => s.selectedMessageId)
  const currentChatId = useStore((s) => s.currentChatId)
  const currentModel = useCurrentModel()
  const busy = useBusy(currentChatId)
  const s = useStore.getState()
  // Each closes ⌘K first, then acts.
  const act = (id: string, label: string, icon: ReactNode, run: () => void): Action => ({
    id,
    label,
    icon,
    run: () => close(run),
  })

  if (target.kind === 'chat') {
    const chat = chats.find((c) => c.id === target.id)
    if (!chat) return null
    return {
      title: `Chat “${chat.title}”`,
      actions: [
        act('open', 'Open chat', <MessageSquareIcon />, () => {
          s.addPick(pickKey.chat(chat.id))
          void s.openChat(chat.id)
        }),
        act(
          'rename',
          'Rename…',
          <PencilLineIcon />,
          () => void s.openChat(chat.id).then(() => s.openPalette('rename')),
        ),
        ...(chat.temporary
          ? []
          : [act('tags', 'Tags…', <TagIcon />, () => void s.openChat(chat.id).then(() => s.openPalette('tags')))]),
        ...(chat.pinned !== null
          ? [act('unbookmark', 'Remove bookmark', <BookmarkXIcon />, () => s.unbookmarkChat(chat))]
          : chat.archivedAt || chat.temporary
            ? []
            : [act('bookmark', 'Bookmark', <BookmarkIcon />, () => s.bookmarkChat(chat))]),
        chat.archivedAt
          ? act('unarchive', 'Mark not done', <CircleIcon />, () => s.unarchive(chat))
          : act('archive', 'Mark done', <CircleCheckIcon />, () => s.archive(chat)),
        ...(chat.temporary
          ? []
          : chat.snoozedUntil !== null
            ? [act('unsnooze', 'Unsnooze', <AlarmClockOffIcon />, () => s.snoozeChats([chat], null))]
            : [act('snooze', 'Snooze…', <AlarmClockIcon />, () => s.snoozeWith([chat]))]),
        act('fork', 'Fork it', <GitForkIcon />, () =>
          reportErrors(
            api.messages.list(chat.id).then((list) => {
              const last = list.at(-1)
              if (last) return s.forkFrom(last)
            }),
          ),
        ),
        act('export', 'Export…', <DownloadIcon />, () =>
          api.chats.export(chat.id).then(
            (name) => name && toast(`Saved ${name}.`),
            (error: Error) => toast.error(error.message),
          ),
        ),
        act('editor', 'Open in editor', <SquareArrowOutUpRightIcon />, () =>
          api.chats.openInEditor(chat.id).then(
            (error) => error && toast.error(error),
            (error: Error) => toast.error(error.message),
          ),
        ),
        act('delete', 'Delete', <Trash2Icon />, () => s.deleteChat(chat)),
      ],
    }
  }

  if (target.kind === 'model') {
    const model = target.model
    const name = modelName(models, model)
    const rerun = rerunTarget(messages, selectedId)
    const current = sameModel(model, currentModel)
    const starred = !!s.settings && starNumber(s.settings.starredModels, model) !== null
    return {
      title: `Model ${name}`,
      actions: [
        ...(current
          ? []
          : [
              act('use', 'Use in this chat', <CpuIcon />, () => {
                s.addPick(pickKey.model(model))
                void s.setModel(model)
              }),
            ]),
        act('star', starred ? 'Unstar' : 'Star, for a shortcut', <StarIcon />, () => toggleStar(model)),
        act('default', 'Make it the default for new chats', <BadgeCheckIcon />, () =>
          reportErrors(
            api.settings.update({ defaultModel: model }).then(() => void toast(`New chats start on ${name}.`)),
          ),
        ),
        ...(current || !s.providers.some((p) => p.id === currentModel?.providerId && p.connected)
          ? []
          : [act('alongside', 'Side by side with it', <ColumnsIcon />, () => s.setAlongside(model))]),
        ...(rerun && !busy ? [act('rerun', 'Rerun the reply with it', <RotateCcwIcon />, () => rerunWith(model))] : []),
      ],
    }
  }

  if (target.kind === 'setting') {
    const entry = settingEntry(target.label)
    if (!entry) return null
    return {
      title: entry.label,
      actions: [
        ...(entry.kind === 'switch'
          ? [
              act('flip', s.settings?.[entry.key] ? 'Turn off' : 'Turn on', <SettingsIcon />, () =>
                reportErrors(flipSetting(entry)),
              ),
            ]
          : []),
        act('show', 'Show in Settings', <SquareArrowOutUpRightIcon />, () => s.showSetting(settingKey(entry))),
      ],
    }
  }

  if (target.kind === 'ask') {
    const text = target.text
    return {
      title: `Ask “${text}”`,
      actions: [
        act('new', 'In a new chat', <MessageSquareIcon />, () => reportErrors(askInNewChat(text))),
        act('quick', 'As a quick answer', <ZapIcon />, () => reportErrors(askQuickly(text))),
        ...(currentChatId
          ? [act('here', 'In this chat', <CornerDownLeftIcon />, () => reportErrors(askInThisChat(text)))]
          : []),
      ],
    }
  }

  if (target.kind === 'handoff') {
    const app = handoffApp(target.id)
    if (!app) return null
    return {
      title: `Continue on ${handoffName(app.id) ?? app.name}`,
      actions: [
        act('summary', 'With a summary', <ScrollTextIcon />, () => reportErrors(continueOn(app.id, false))),
        act('whole', 'With the whole chat', <FileTextIcon />, () => reportErrors(continueOn(app.id, true))),
      ],
    }
  }

  if (target.kind === 'prompt') {
    const prompt = prompts.find((p) => p.id === target.id)
    if (!prompt) return null
    return {
      title: `Saved prompt “${prompt.name}”`,
      actions: [
        act('run', 'Run it', <BookTextIcon />, () => {
          s.addPick(pickKey.prompt(prompt.id))
          reportErrors(s.runPrompt(prompt))
        }),
        act('edit', 'Edit in Settings', <SettingsIcon />, () => s.editPrompt(prompt.id)),
        act('copy', 'Copy its text', <CopyIcon />, () => copyText(prompt.text, 'Prompt copied.')),
      ],
    }
  }

  const index = messages.findIndex((m) => m.id === target.id)
  const message = messages[index]
  if (!message) return null
  const text = messageText(message)
  const reply = message.role === 'assistant'
  const copies = reply ? structuredCopies(message) : null
  const can = messageActions(messages, index, busy)
  const plain = copies?.card ?? markdownToPlainText(text)
  return {
    title: reply ? 'Selected reply' : 'Selected message',
    actions: [
      ...(text
        ? [
            act('copy', 'Copy', <CopyIcon />, () =>
              copies
                ? copyText(copies.json, 'Reply copied as JSON.')
                : reply
                  ? copyReply(text)
                  : copyText(text, 'Message copied.'),
            ),
            copies
              ? act('copy-json', 'Copy as JSON', <CopyIcon />, () => copyText(copies.json, 'Reply copied as JSON.'))
              : act('copy-markdown', 'Copy as Markdown', <CopyIcon />, () => copyText(text, 'Copied as Markdown.')),
            act('copy-plain', 'Copy as plain text', <ClipboardTypeIcon />, () =>
              copyText(plain, 'Copied as plain text.'),
            ),
          ]
        : []),
      ...(can.canPaste
        ? [
            act('paste', 'Paste', <ClipboardPasteIcon />, () => (copies ? pasteBack(copies.json) : pasteReply(text))),
            copies
              ? act('paste-json', 'Paste as JSON', <ClipboardPasteIcon />, () => pasteBack(copies.json))
              : act('paste-markdown', 'Paste as Markdown', <ClipboardPasteIcon />, () => pasteBack(text)),
            act('paste-plain', 'Paste as plain text', <ClipboardTypeIcon />, () => pasteBack(plain)),
          ]
        : []),
      ...(can.canEdit ? [act('edit', 'Edit', <PencilIcon />, () => s.setEditRequested(message.id))] : []),
      ...(can.canRegenerate
        ? [
            act('regenerate', message.status === 'error' ? 'Try again' : 'Regenerate', <RotateCcwIcon />, () =>
              startReply(() => api.messages.regenerate(message.chatId, message.id), message.chatId),
            ),
            ...(message.status === 'error'
              ? []
              : [act('rerun', 'Rerun with model…', <RotateCcwIcon />, () => s.openPalette('rerun'))]),
          ]
        : []),
      ...(text
        ? [
            act('pin', 'Pin to chat', <PinIcon />, () => reportErrors(s.pinMessage(message))),
            act('remember', 'Remember…', <BrainIcon />, () => s.setRemembering(text)),
          ]
        : []),
      act('fork', 'Fork from here', <GitForkIcon />, () => reportErrors(s.forkFrom(message))),
      ...(message.branch && !message.comparedWith && !busy
        ? [act('delete-version', 'Delete this version', <Trash2Icon />, () => deleteVersion(message))]
        : []),
    ],
  }
}
