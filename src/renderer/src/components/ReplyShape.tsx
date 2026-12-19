import { useEffect, useState } from 'react'
import { PlusIcon, XIcon } from 'lucide-react'
import { FIELD_TYPES, fieldsSchema, readSchema } from '@shared/structured'
import type { ReplyShape, ShapeAction, ShapeField } from '@shared/types'
import { api, reportErrors } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

const SELECT =
  'h-control-md rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-foreground/80 dark:bg-white/5'

const NEW_FIELD: ShapeField = { name: '', type: 'text', description: '' }

/**
 * A saved prompt's reply shape (structured output, 6.11): off for an ordinary reply, or a few
 * fields the reply has to fill in, as JSON. "JSON Schema" shows the schema the fields make, and
 * lets you write your own for shapes the fields can't, like a list of objects. Saves each change.
 */
export function ReplyShapeEditor({
  shape,
  onChange,
}: {
  shape: ReplyShape | null
  onChange: (shape: ReplyShape | null) => void
}) {
  const [fields, setFields] = useState<ShapeField[]>(shape?.fields ?? [])
  const [showSchema, setShowSchema] = useState(!!shape?.schema)
  const [schemaText, setSchemaText] = useState(() => schemaTextOf(shape))
  const [error, setError] = useState<string | null>(null)
  const own = shape?.schema ?? null
  // What its card does (9.22) stays through every change to the fields or schema.
  const withAction = (next: ReplyShape): ReplyShape => (shape?.action ? { ...next, action: shape.action } : next)
  const [shortcuts, setShortcuts] = useState<string[]>([])
  useEffect(() => {
    let current = true
    reportErrors(
      api.tools
        .list()
        .then((tools) => current && setShortcuts(tools.find((t) => t.name === 'run_shortcut')?.scopes ?? [])),
    )
    return () => {
      current = false
    }
  }, [])

  const saveFields = (next: ShapeField[]): void => {
    setFields(next)
    setSchemaText(JSON.stringify(fieldsSchema(next), null, 2))
    onChange(withAction({ fields: next, schema: null }))
  }
  const change = (i: number, patch: Partial<ShapeField>): ShapeField[] =>
    fields.map((f, at) => (at === i ? { ...f, ...patch } : f))

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div>Reply shape</div>
          <div className="text-xs text-muted-foreground">
            {shape ? 'The reply is JSON that fits it, shown as a card' : 'Off: an ordinary reply'}
          </div>
        </div>
        <Switch
          aria-label="Give the reply a shape"
          checked={!!shape}
          onCheckedChange={(on) => {
            if (!on) return onChange(null)
            const start = fields.length ? fields : [{ ...NEW_FIELD }]
            setFields(start)
            setSchemaText(JSON.stringify(fieldsSchema(start), null, 2))
            onChange(withAction({ fields: start, schema: null }))
          }}
        />
      </div>
      {shape && !own && (
        <div className="flex flex-col gap-1.5">
          {fields.map((field, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <Input
                aria-label="Field name"
                placeholder="name, e.g. title"
                value={field.name}
                onChange={(e) => setFields(change(i, { name: e.target.value }))}
                onBlur={() => saveFields(fields)}
                className="h-control-md w-28 font-mono text-xs"
              />
              <select
                aria-label="Field type"
                className={SELECT}
                value={field.type}
                onChange={(e) => saveFields(change(i, { type: e.target.value as ShapeField['type'] }))}
              >
                {Object.entries(FIELD_TYPES).map(([type, { label }]) => (
                  <option key={type} value={type}>
                    {label}
                  </option>
                ))}
              </select>
              <Input
                aria-label="What goes in it"
                placeholder="What goes in it (optional)"
                value={field.description}
                onChange={(e) => setFields(change(i, { description: e.target.value }))}
                onBlur={() => saveFields(fields)}
                className="h-control-md min-w-0 flex-1 text-xs"
              />
              <button
                type="button"
                aria-label={`Remove ${field.name || 'field'}`}
                title={`Remove ${field.name || 'field'}`}
                className="rounded-full p-1 text-muted-foreground hover:bg-muted active:bg-pressed"
                onClick={() => saveFields(fields.filter((_, at) => at !== i))}
              >
                <XIcon className="size-3" />
              </button>
            </div>
          ))}
          <div>
            <Button
              size="md"
              variant="ghost"
              className="text-muted-foreground"
              onClick={() => setFields([...fields, { ...NEW_FIELD }])}
            >
              <PlusIcon /> Add field
            </Button>
          </div>
        </div>
      )}
      {shape && (
        <ActionPicker
          action={shape.action ?? null}
          shortcuts={shortcuts}
          onChange={(action) => {
            const rest: ReplyShape = { fields: shape.fields, schema: shape.schema }
            onChange(action ? { ...rest, action } : rest)
          }}
        />
      )}
      {shape && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="text-xs text-link underline decoration-current/40 underline-offset-2 hover:decoration-current"
              onClick={() => setShowSchema(!showSchema)}
            >
              {showSchema ? 'Hide JSON Schema' : 'JSON Schema'}
            </button>
            {own && (
              <button
                type="button"
                className="text-xs text-muted-foreground underline-offset-2 hover:underline"
                onClick={() => {
                  setError(null)
                  saveFields(fields.length ? fields : [{ ...NEW_FIELD }])
                }}
              >
                Use fields instead
              </button>
            )}
          </div>
          {showSchema && (
            <>
              <Textarea
                aria-label="JSON Schema"
                value={schemaText}
                onChange={(e) => setSchemaText(e.target.value)}
                onBlur={() => {
                  // Unchanged from what the fields make, it stays the fields.
                  if (!own && schemaText === JSON.stringify(fieldsSchema(fields), null, 2)) return setError(null)
                  const read = readSchema(schemaText)
                  if ('error' in read) return setError(read.error)
                  setError(null)
                  onChange(withAction({ fields, schema: read.schema }))
                }}
                className="min-h-32 font-mono text-xs"
              />
              <p className={error ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
                {error ??
                  (own
                    ? 'Your own schema, used in place of the fields.'
                    : 'What the fields make. Edit it to write your own, e.g. a list of objects.')}
              </p>
            </>
          )}
        </div>
      )}
    </div>
  )
}

const schemaTextOf = (shape: ReplyShape | null): string =>
  JSON.stringify(shape?.schema ?? fieldsSchema(shape?.fields ?? []), null, 2)

/** Which field names each action reads (reply-actions.ts), for the hint under the picker. */
const ACTION_FIELDS: Record<ShapeAction['kind'], string> = {
  calendar: 'It reads fields named title, start (YYYY-MM-DD or YYYY-MM-DDTHH:MM), end, location and notes.',
  contacts: 'It reads fields named name, phone, email, company, jobTitle, address, birthday and notes.',
  reminders:
    'It reads fields named title, due (YYYY-MM-DD or YYYY-MM-DDTHH:MM), notes and list, and adds it at once, with Undo. Reminders has to be on in Settings → Tools.',
  shortcut: 'The shortcut gets the reply’s JSON as its input.',
}

/**
 * What the card does with the reply (9.22): nothing, add it to Calendar or Contacts, or hand it to a
 * shortcut. You press the card's button; the model can't.
 */
function ActionPicker({
  action,
  shortcuts,
  onChange,
}: {
  action: ShapeAction | null
  shortcuts: string[]
  onChange: (action: ShapeAction | null) => void
}) {
  const value = action ? (action.kind === 'shortcut' ? `shortcut:${action.shortcut}` : action.kind) : ''
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-4">
        <div>Card button</div>
        <select
          aria-label="Card button"
          className={SELECT}
          value={value}
          onChange={(e) => {
            const picked = e.target.value
            if (!picked) return onChange(null)
            if (picked.startsWith('shortcut:')) return onChange({ kind: 'shortcut', shortcut: picked.slice(9) })
            onChange({ kind: picked as 'calendar' | 'contacts' | 'reminders' })
          }}
        >
          <option value="">None</option>
          <option value="calendar">Add to Calendar</option>
          <option value="contacts">Add to Contacts</option>
          <option value="reminders">Add to Reminders</option>
          {/* One you saved that's gone from Shortcuts still shows, so it isn't lost silently. */}
          {[...new Set([...shortcuts, ...(action?.kind === 'shortcut' ? [action.shortcut] : [])])].map((name) => (
            <option key={name} value={`shortcut:${name}`}>
              Run “{name}”
            </option>
          ))}
        </select>
      </div>
      {action && <p className="text-xs text-muted-foreground">{ACTION_FIELDS[action.kind]}</p>}
    </div>
  )
}
