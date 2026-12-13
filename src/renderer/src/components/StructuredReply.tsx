import { useState } from 'react'
import { BookUserIcon, BracesIcon, CalendarPlusIcon, ListTodoIcon, PlayIcon, TriangleAlertIcon } from 'lucide-react'
import { toast } from 'sonner'
import { actionLabel, fieldLabel, parseReply, partialReply, valueText } from '@shared/structured'
import type { ReplyFormat, ShapeAction } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api, reportErrors } from '@/lib/api'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { Markdown } from './Markdown'

/**
 * A structured reply (6.11): its JSON as a card of fields, filling in as it streams, with a JSON
 * toggle. A reply that doesn't fit its shape isn't a card: it shows as written, under a warning.
 */
export function StructuredReply({
  messageId,
  text,
  format,
  streaming,
}: {
  messageId: string
  text: string
  format: ReplyFormat
  streaming: boolean
}) {
  const [json, setJson] = useState(false)
  if (format.fits === false) {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
          <TriangleAlertIcon className="size-3.5 shrink-0" />
          This doesn’t match {format.name}.
        </div>
        {text && <Markdown text={text} streaming={false} messageId={messageId} />}
      </div>
    )
  }
  const value = streaming || format.fits === undefined ? partialReply(text) : parseReply(text)
  const pretty = value === undefined ? text : JSON.stringify(value, null, 2)
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <BracesIcon className="size-3.5 text-teal" />
        <span>{format.name}</span>
        <button
          type="button"
          className="ml-auto underline-offset-2 hover:text-foreground hover:underline"
          onClick={() => setJson(!json)}
        >
          {json ? 'Card' : 'JSON'}
        </button>
      </div>
      {json ? (
        <Markdown text={`\`\`\`json\n${pretty}\n\`\`\``} streaming={streaming} messageId={messageId} />
      ) : (
        <div className="selectable rounded-lg border bg-card px-3 py-2">
          {value && typeof value === 'object' ? <Fields value={value as Record<string, unknown>} /> : null}
        </div>
      )}
      {/* What its shape does with it (9.22), once it's whole and fits. */}
      {format.action && !streaming && format.fits === true && !!value && typeof value === 'object' && (
        <ActionButton messageId={messageId} action={format.action} />
      )}
    </div>
  )
}

const ACTION_ICONS = { calendar: CalendarPlusIcon, contacts: BookUserIcon, reminders: ListTodoIcon, shortcut: PlayIcon }

/**
 * The card's action (9.22): Add to Calendar or Contacts opens the app's own Add dialog with the
 * reply in it; Add to Reminders adds it at once, with Undo on the toast; a shortcut runs with the
 * reply's JSON. Pressing it is the yes, so nothing else asks.
 */
function ActionButton({ messageId, action }: { messageId: string; action: ShapeAction }) {
  const chatId = useStore((s) => s.currentChatId)
  const [busy, setBusy] = useState(false)
  const Icon = ACTION_ICONS[action.kind]
  return (
    <div>
      <Button
        size="sm"
        variant="outline"
        className="h-7 gap-1.5"
        disabled={busy || !chatId}
        onClick={() => {
          setBusy(true)
          reportErrors(
            api.messages
              .act(chatId!, messageId)
              .then(({ said, reminderId }) =>
                toast.success(said.length > 300 ? `${said.slice(0, 300)}…` : said, {
                  // A reminder is added at once, so it can be taken back (9.10).
                  ...(reminderId && {
                    action: {
                      label: 'Undo',
                      onClick: () =>
                        reportErrors(api.messages.undoReminder(reminderId).then(() => void toast('Reminder removed.'))),
                    },
                  }),
                }),
              )
              .finally(() => setBusy(false)),
          )
        }}
      >
        <Icon className="size-3.5" />
        {actionLabel(action)}
      </Button>
    </div>
  )
}

/** An object's fields: a name over each value, lists as bullets, nested objects indented. */
function Fields({ value, nested = false }: { value: Record<string, unknown>; nested?: boolean }) {
  return (
    <dl className={cn('flex flex-col gap-2', nested && 'border-l pl-3')}>
      {Object.entries(value).map(([key, field]) => (
        <div key={key}>
          <dt className="text-xs text-muted-foreground">{fieldLabel(key)}</dt>
          <dd>
            <Value value={field} />
          </dd>
        </div>
      ))}
    </dl>
  )
}

function Value({ value }: { value: unknown }) {
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-muted-foreground">None</span>
    return (
      <ul className="list-disc pl-5">
        {value.map((item, i) => (
          <li key={i}>
            <Value value={item} />
          </li>
        ))}
      </ul>
    )
  }
  if (value && typeof value === 'object') return <Fields value={value as Record<string, unknown>} nested />
  const text = valueText(value)
  return text ? <span className="whitespace-pre-wrap">{text}</span> : <span className="text-muted-foreground">—</span>
}
