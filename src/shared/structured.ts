import type { JsonSchema, ReplyFormat, ReplyShape, ShapeAction, ShapeField } from './types'

/**
 * Structured output: a reply that fits a shape you give, as JSON, rather than prose. A saved
 * prompt sets the shape as a few fields (or a JSON Schema of your own); the model is held to it by
 * the provider where it can be, and asked for it where it can't. See docs/concepts/structured-output.md.
 */

/** The kinds of field the editor offers, with how each is written in JSON Schema. */
export const FIELD_TYPES: Record<ShapeField['type'], { label: string; schema: JsonSchema }> = {
  text: { label: 'Text', schema: { type: 'string' } },
  number: { label: 'Number', schema: { type: 'number' } },
  'yes-no': { label: 'Yes or no', schema: { type: 'boolean' } },
  date: { label: 'Date', schema: { type: 'string', format: 'date' } },
  list: { label: 'List of text', schema: { type: 'array', items: { type: 'string' } } },
}

/**
 * The fields as a JSON Schema: an object with each field required and nothing else allowed, which
 * is what providers' strict modes ask for. A date says how to write it, since `format` alone
 * isn't enforced everywhere.
 */
export function fieldsSchema(fields: ShapeField[]): JsonSchema {
  const named = fields.filter((f) => f.name.trim())
  return {
    type: 'object',
    properties: Object.fromEntries(
      named.map((f) => {
        const description = [f.description.trim(), f.type === 'date' ? 'As YYYY-MM-DD.' : ''].filter(Boolean).join(' ')
        return [f.name.trim(), { ...FIELD_TYPES[f.type].schema, ...(description ? { description } : {}) }]
      }),
    ),
    required: named.map((f) => f.name.trim()),
    additionalProperties: false,
  }
}

/**
 * Whether a schema keeps to what strict modes take (OpenAI's, and OpenRouter's, which passes it on):
 * every object lists all its properties as required and allows no others. The fields always make
 * one; a schema of your own may not, and a strict mode refuses the whole request for it.
 */
export function strictSchema(schema: object): boolean {
  const s = schema as {
    type?: string | string[]
    properties?: Record<string, JsonSchema>
    required?: string[]
    additionalProperties?: unknown
    items?: JsonSchema
    anyOf?: JsonSchema[]
    $defs?: Record<string, JsonSchema>
  }
  if ([s.type].flat().includes('object') || s.properties) {
    const keys = Object.keys(s.properties ?? {})
    if (s.additionalProperties !== false || keys.some((key) => !s.required?.includes(key))) return false
  }
  const nested = [
    ...Object.values(s.properties ?? {}),
    ...(s.items ? [s.items] : []),
    ...(s.anyOf ?? []),
    ...Object.values(s.$defs ?? {}),
  ]
  return nested.every(strictSchema)
}

/** A shape's schema: your own when you wrote one, else the fields'. Null when it has neither. */
export function shapeSchema(shape: ReplyShape | null): JsonSchema | null {
  if (!shape) return null
  if (shape.schema) return shape.schema
  return shape.fields.some((f) => f.name.trim()) ? fieldsSchema(shape.fields) : null
}

/** What a saved prompt asks of the reply to the message it fills in, named after the prompt. */
export function replyFormat(prompt: { name: string; shape: ReplyShape | null }): ReplyFormat | null {
  const schema = shapeSchema(prompt.shape)
  const action = prompt.shape?.action
  return schema ? { name: prompt.name, schema, ...(action && { action }) } : null
}

/** A text field for the shapes below: required, as strict modes want, with what goes in it. */
const text = (description: string): JsonSchema => ({ type: 'string', description })
const texts = (description: string): JsonSchema => ({ type: 'array', items: { type: 'string' }, description })
const strict = (properties: Record<string, JsonSchema>): JsonSchema => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
})

/**
 * Shapes that come with pockagent, each with what its card does (9.22): an Event goes to Calendar,
 * a Contact to Contacts, a Reminder to Reminders. They're in the shape menu beside your saved
 * prompts' shapes.
 */
export const BUILT_IN_SHAPES: ReplyFormat[] = [
  {
    name: 'Event',
    schema: strict({
      title: text('What it is.'),
      start: text('When it starts, as YYYY-MM-DDTHH:MM in local time, or YYYY-MM-DD for an all-day event.'),
      end: text('When it ends, written the same way. Empty when it isn’t said.'),
      location: text('Where it is. Empty when it isn’t said.'),
      notes: text('Anything else worth keeping with it. Empty if nothing.'),
    }),
    action: { kind: 'calendar' },
  },
  {
    name: 'Contact',
    schema: strict({
      name: text('Their full name.'),
      phone: texts('Their phone numbers.'),
      email: texts('Their email addresses.'),
      company: text('Where they work. Empty when it isn’t said.'),
      jobTitle: text('Their job. Empty when it isn’t said.'),
      address: text('Their postal address on one line. Empty when it isn’t said.'),
      birthday: text('As YYYY-MM-DD. Empty when it isn’t said.'),
      notes: text('Anything else worth keeping. Empty if nothing.'),
    }),
    action: { kind: 'contacts' },
  },
  {
    name: 'Reminder',
    schema: strict({
      title: text('What to be reminded of.'),
      due: text('When it’s due, as YYYY-MM-DDTHH:MM in local time, or YYYY-MM-DD for a day. Empty if not said.'),
      notes: text('Anything else worth keeping with it. Empty if nothing.'),
    }),
    action: { kind: 'reminders' },
  },
]

/** Every shape a message can ask for: your saved prompts' (6.34), then the built-in ones (9.22). */
export const shapeChoices = (prompts: { name: string; shape: ReplyShape | null }[]): ReplyFormat[] => [
  ...savedShapes(prompts),
  ...BUILT_IN_SHAPES,
]

/** An action's button: "Add to Calendar", "Run “Log it”". */
export function actionLabel(action: ShapeAction): string {
  if (action.kind === 'calendar') return 'Add to Calendar'
  if (action.kind === 'contacts') return 'Add to Contacts'
  if (action.kind === 'reminders') return 'Add to Reminders'
  return `Run “${action.shortcut}”`
}

/**
 * The shapes any message can ask for (6.34): each saved prompt's that has one, named after it.
 * Picking one asks for that shape without running the prompt.
 */
export function savedShapes(prompts: { name: string; shape: ReplyShape | null }[]): ReplyFormat[] {
  return prompts.flatMap((prompt) => {
    const format = replyFormat(prompt)
    return format ? [format] : []
  })
}

/** Whether `format` is the shape `picked` asks for: by name and schema, as two prompts can share a name. */
export const sameShape = (format: ReplyFormat, picked: ReplyFormat | null): boolean =>
  !!picked && format.name === picked.name && JSON.stringify(format.schema) === JSON.stringify(picked.schema)

/** A shape's top-level fields as the card names them, for a hover: "Title, When, People". */
export function shapeFieldNames(schema: JsonSchema): string {
  return Object.keys((schema as { properties?: Record<string, unknown> }).properties ?? {})
    .map(fieldLabel)
    .join(', ')
}

/** A JSON Schema typed into Settings, or why it isn't one. */
export function readSchema(text: string): { schema: JsonSchema } | { error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { error: 'That isn’t valid JSON.' }
  }
  if (!isObject(parsed)) return { error: 'A schema is a JSON object, like {"type": "object", …}.' }
  if (parsed.type !== 'object') return { error: 'The reply has to be an object: set "type": "object".' }
  return { schema: parsed }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The JSON in a finished reply, or undefined when there's none. A model asked in words (not held
 * to it by the provider) sometimes wraps it in a ```json fence, or adds a line around it.
 */
export function parseReply(text: string): unknown {
  const fenced = /```(?:json)?\s*\n([\s\S]*?)\n```/.exec(text)?.[1]
  const body = fenced ?? text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  try {
    return JSON.parse(body.trim())
  } catch {
    return undefined
  }
}

/**
 * As much of a reply still being written as can be read: the JSON so far, with its open strings,
 * lists and objects closed. A key or value cut off partway is left out until it's whole, so the
 * card fills in field by field. Undefined until there's an object to show.
 */
export function partialReply(text: string): Record<string, unknown> | undefined {
  const start = text.indexOf('{')
  if (start < 0) return undefined
  let body = text.slice(start)
  // Each try drops what follows the last comma, until what's left closes into valid JSON.
  for (let tries = 0; tries < 50 && body; tries++) {
    const parsed = closeJson(body)
    if (parsed !== undefined) return isObject(parsed) ? parsed : undefined
    const comma = body.lastIndexOf(',')
    if (comma < 0) break
    body = body.slice(0, comma)
  }
  const empty = closeJson('{')
  return isObject(empty) ? empty : undefined
}

/** `text` with its open string, lists and objects closed, parsed; undefined if that isn't JSON. */
function closeJson(text: string): unknown {
  const open: string[] = []
  let inString = false
  let escaped = false
  for (const char of text) {
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
    } else if (char === '"') inString = true
    else if (char === '{') open.push('}')
    else if (char === '[') open.push(']')
    else if (char === '}' || char === ']') open.pop()
  }
  let closed = inString ? `${escaped ? text.slice(0, -1) : text}"` : text
  // A key with no value yet, or a trailing comma, can't close.
  closed = closed.replace(/,\s*$/, '').replace(/,?\s*"[^"]*"\s*:\s*$/, '')
  try {
    return JSON.parse(closed + open.reverse().join(''))
  } catch {
    return undefined
  }
}

/**
 * Whether `value` fits `schema`, checking what the field editor writes and what hand-written
 * schemas use most: types, required and extra properties, list items and allowed values. Anything
 * else in a schema (patterns, lengths, `$ref`) is the provider's to enforce, not checked here.
 */
export function fitsSchema(value: unknown, schema: JsonSchema): boolean {
  const s = schema as {
    type?: string | string[]
    properties?: Record<string, JsonSchema>
    required?: string[]
    additionalProperties?: boolean
    items?: JsonSchema
    enum?: unknown[]
    anyOf?: JsonSchema[]
  }
  if (s.anyOf) return s.anyOf.some((option) => fitsSchema(value, option))
  if (s.enum && !s.enum.some((allowed) => JSON.stringify(allowed) === JSON.stringify(value))) return false
  const types = s.type === undefined ? [] : Array.isArray(s.type) ? s.type : [s.type]
  if (types.length > 0 && !types.some((type) => isType(value, type))) return false
  if (isObject(value)) {
    if (s.required?.some((key) => !(key in value))) return false
    for (const [key, field] of Object.entries(value)) {
      const rule = s.properties?.[key]
      if (rule) {
        if (!fitsSchema(field, rule)) return false
      } else if (s.additionalProperties === false) return false
    }
  }
  if (Array.isArray(value) && s.items) return value.every((item) => fitsSchema(item, s.items!))
  return true
}

function isType(value: unknown, type: string): boolean {
  switch (type) {
    case 'object':
      return isObject(value)
    case 'array':
      return Array.isArray(value)
    case 'string':
      return typeof value === 'string'
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
    case 'integer':
      return Number.isInteger(value)
    case 'boolean':
      return typeof value === 'boolean'
    case 'null':
      return value === null
    default:
      return true
  }
}

/**
 * What Copy and Paste back give for a structured reply that fits: its JSON, tidied, and the card
 * as text (for ⇧, the plain-text versions). Null for any other reply.
 */
export function structuredCopies(message: {
  parts: { type: string; text?: string }[]
  format: ReplyFormat | null
}): { json: string; card: string } | null {
  if (!message.format?.fits) return null
  const value = parseReply(message.parts.flatMap((p) => (p.type === 'text' ? [p.text ?? ''] : [])).join(''))
  return value === undefined ? null : { json: JSON.stringify(value, null, 2), card: cardText(value) }
}

/** A field's name as the card shows it: `due_date` and `dueDate` as "Due date". */
export const fieldLabel = (key: string): string => {
  const words = key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** A value as the card writes it: yes or no for a boolean, and nothing for null. */
export const valueText = (value: unknown): string =>
  value === true ? 'Yes' : value === false ? 'No' : value === null || value === undefined ? '' : String(value)

/**
 * The card as plain text, for ⇧-Copy and ⇧-Paste back: a line a field, lists as bullets under
 * their name, nested objects indented.
 */
export function cardText(value: unknown, indent = ''): string {
  if (!isObject(value)) return Array.isArray(value) ? listText(value, indent) : `${indent}${valueText(value)}`
  return Object.entries(value)
    .map(([key, field]) => {
      const label = `${indent}${fieldLabel(key)}:`
      if (Array.isArray(field)) return field.length ? `${label}\n${listText(field, `${indent}  `)}` : `${label} none`
      if (isObject(field)) return `${label}\n${cardText(field, `${indent}  `)}`
      return `${label} ${valueText(field)}`
    })
    .join('\n')
}

function listText(items: unknown[], indent: string): string {
  return items
    .map((item) => (isObject(item) ? `${indent}-\n${cardText(item, `${indent}  `)}` : `${indent}- ${valueText(item)}`))
    .join('\n')
}
