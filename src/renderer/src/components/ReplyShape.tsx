import { useState } from 'react'
import { PlusIcon, XIcon } from 'lucide-react'
import { FIELD_TYPES, fieldsSchema, readSchema } from '@shared/structured'
import type { ReplyShape, ShapeField } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

const SELECT =
  'h-8 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring dark:bg-input/30'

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

  const saveFields = (next: ShapeField[]): void => {
    setFields(next)
    setSchemaText(JSON.stringify(fieldsSchema(next), null, 2))
    onChange({ fields: next, schema: null })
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
            onChange({ fields: start, schema: null })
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
                className="h-8 w-28 font-mono text-xs"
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
                className="h-8 min-w-0 flex-1 text-xs"
              />
              <button
                type="button"
                aria-label={`Remove ${field.name || 'field'}`}
                className="rounded-full p-1 text-muted-foreground hover:bg-muted"
                onClick={() => saveFields(fields.filter((_, at) => at !== i))}
              >
                <XIcon className="size-3" />
              </button>
            </div>
          ))}
          <div>
            <Button
              size="sm"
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
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="text-xs text-teal-text underline-offset-2 hover:underline"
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
                  onChange({ fields, schema: read.schema })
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
