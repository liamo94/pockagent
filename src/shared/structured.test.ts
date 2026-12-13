import { describe, expect, it } from 'vitest'
import {
  actionLabel,
  BUILT_IN_SHAPES,
  cardText,
  fieldLabel,
  fieldsSchema,
  fitsSchema,
  parseReply,
  partialReply,
  readSchema,
  replyFormat,
  sameShape,
  savedShapes,
  shapeChoices,
  shapeFieldNames,
  strictSchema,
  structuredCopies,
} from './structured'
import type { ShapeField } from './types'

const event: ShapeField[] = [
  { name: 'title', type: 'text', description: 'What it is' },
  { name: 'date', type: 'date', description: '' },
  { name: 'people', type: 'list', description: '' },
  { name: 'all_day', type: 'yes-no', description: '' },
  { name: '', type: 'number', description: 'left out: no name' },
]

describe('fieldsSchema', () => {
  it('writes the fields as a strict object, every field required', () => {
    expect(fieldsSchema(event)).toEqual({
      type: 'object',
      properties: {
        title: { type: 'string', description: 'What it is' },
        date: { type: 'string', format: 'date', description: 'As YYYY-MM-DD.' },
        people: { type: 'array', items: { type: 'string' } },
        all_day: { type: 'boolean' },
      },
      required: ['title', 'date', 'people', 'all_day'],
      additionalProperties: false,
    })
  })

  it('makes a prompt’s format from its own schema first, else its fields, else none', () => {
    const own = { type: 'object', properties: {} }
    expect(replyFormat({ name: 'Event', shape: { fields: event, schema: own } })).toEqual({
      name: 'Event',
      schema: own,
    })
    expect(replyFormat({ name: 'Event', shape: { fields: event, schema: null } })?.schema).toEqual(fieldsSchema(event))
    expect(replyFormat({ name: 'Event', shape: { fields: [], schema: null } })).toBeNull()
    expect(replyFormat({ name: 'Event', shape: null })).toBeNull()
  })
})

describe('savedShapes', () => {
  it('offers each saved prompt’s shape by its name, for any message', () => {
    const prompts = [
      { name: 'Event', shape: { fields: event, schema: null } },
      { name: 'Plain', shape: null },
      { name: 'Empty', shape: { fields: [{ name: '', type: 'text' as const, description: '' }], schema: null } },
    ]
    const shapes = savedShapes(prompts)
    expect(shapes.map((s) => s.name)).toEqual(['Event'])
    expect(shapeFieldNames(shapes[0]!.schema)).toBe('Title, Date, People, All day')
  })

  it('tells two prompts’ shapes with the same name apart', () => {
    const [full, short] = savedShapes([
      { name: 'Event', shape: { fields: event, schema: null } },
      { name: 'Event', shape: { fields: [event[0]!], schema: null } },
    ])
    expect(sameShape(full!, savedShapes([{ name: 'Event', shape: { fields: event, schema: null } }])[0]!)).toBe(true)
    expect(sameShape(short!, full!)).toBe(false)
    expect(sameShape(full!, null)).toBe(false)
  })
})

describe('strictSchema', () => {
  it('says whether every object requires all its fields and allows no others, nested ones too', () => {
    expect(strictSchema(fieldsSchema(event))).toBe(true)
    const loose = { type: 'object', properties: { title: { type: 'string' } } }
    expect(strictSchema(loose)).toBe(false)
    expect(strictSchema({ ...loose, required: ['title'], additionalProperties: false })).toBe(true)
    const list = (item: object) => ({
      type: 'object',
      properties: { people: { type: 'array', items: item } },
      required: ['people'],
      additionalProperties: false,
    })
    expect(strictSchema(list({ type: 'object', properties: { name: { type: 'string' } } }))).toBe(false)
    expect(
      strictSchema(
        list({
          type: 'object',
          properties: { name: { type: 'string' } },
          required: ['name'],
          additionalProperties: false,
        }),
      ),
    ).toBe(true)
  })
})

describe('readSchema', () => {
  it('takes a JSON object schema, and says what’s wrong with anything else', () => {
    expect(readSchema('{"type":"object"}')).toEqual({ schema: { type: 'object' } })
    expect(readSchema('{nope')).toEqual({ error: 'That isn’t valid JSON.' })
    expect(readSchema('[]')).toMatchObject({ error: expect.stringContaining('JSON object') })
    expect(readSchema('{"type":"array"}')).toMatchObject({ error: expect.stringContaining('"type": "object"') })
  })
})

describe('fitsSchema', () => {
  const schema = fieldsSchema(event)
  const good = { title: 'Lunch', date: '2026-12-09', people: ['Sam'], all_day: false }

  it('checks types, required and extra fields, and list items', () => {
    expect(fitsSchema(good, schema)).toBe(true)
    expect(fitsSchema({ ...good, title: 3 }, schema)).toBe(false)
    expect(fitsSchema({ title: 'Lunch' }, schema)).toBe(false)
    expect(fitsSchema({ ...good, extra: 1 }, schema)).toBe(false)
    expect(fitsSchema({ ...good, people: ['Sam', 2] }, schema)).toBe(false)
    expect(fitsSchema('Lunch', schema)).toBe(false)
  })

  it('checks allowed values and alternatives in a schema of your own', () => {
    expect(fitsSchema('high', { enum: ['low', 'high'] })).toBe(true)
    expect(fitsSchema('max', { enum: ['low', 'high'] })).toBe(false)
    expect(fitsSchema(null, { anyOf: [{ type: 'string' }, { type: 'null' }] })).toBe(true)
  })
})

describe('parseReply', () => {
  it('reads the JSON, from a fence or with words around it', () => {
    expect(parseReply('{"a":1}')).toEqual({ a: 1 })
    expect(parseReply('Here it is:\n```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(parseReply('Sure! {"a":1} Hope that helps.')).toEqual({ a: 1 })
    expect(parseReply('No JSON here.')).toBeUndefined()
  })
})

describe('partialReply', () => {
  it('reads as much of a streaming reply as is whole', () => {
    expect(partialReply('')).toBeUndefined()
    expect(partialReply('{')).toEqual({})
    expect(partialReply('{"title": "Lun')).toEqual({ title: 'Lun' })
    expect(partialReply('{"title": "Lunch", "da')).toEqual({ title: 'Lunch' })
    expect(partialReply('{"title": "Lunch", "date":')).toEqual({ title: 'Lunch' })
    expect(partialReply('{"title": "Lunch", "people": ["Sam", "Al')).toEqual({ title: 'Lunch', people: ['Sam', 'Al'] })
    expect(partialReply('{"n": 4')).toEqual({ n: 4 })
    expect(partialReply('{"ok": tr')).toEqual({})
  })
})

describe('the card', () => {
  it('names fields the way people write them', () => {
    expect(fieldLabel('all_day')).toBe('All day')
    expect(fieldLabel('dueDate')).toBe('Due date')
  })

  it('writes itself as text: a line a field, lists as bullets, nested objects indented', () => {
    const value = { title: 'Lunch', all_day: false, people: ['Sam', 'Al'], where: { city: 'Leeds' }, notes: [] }
    expect(cardText(value)).toBe(
      ['Title: Lunch', 'All day: No', 'People:', '  - Sam', '  - Al', 'Where:', '  City: Leeds', 'Notes: none'].join(
        '\n',
      ),
    )
  })
})

describe('structuredCopies', () => {
  const schema = { type: 'object' }
  const reply = (fits?: boolean) => ({
    parts: [{ type: 'text', text: '{"title":"Lunch","people":["Sam"]}' }],
    format: { name: 'Event', schema, ...(fits === undefined ? {} : { fits }) },
  })

  it('gives a fitting reply’s JSON, tidied, and its card as text', () => {
    expect(structuredCopies(reply(true))).toEqual({
      json: '{\n  "title": "Lunch",\n  "people": [\n    "Sam"\n  ]\n}',
      card: 'Title: Lunch\nPeople:\n  - Sam',
    })
  })

  it('gives nothing for one that doesn’t fit, is still writing, or is ordinary', () => {
    expect(structuredCopies(reply(false))).toBeNull()
    expect(structuredCopies(reply())).toBeNull()
    expect(structuredCopies({ parts: [], format: null })).toBeNull()
  })
})

describe('shapes that act (9.22)', () => {
  it('carries a shape’s action to the message, and offers the built-in ones after yours', () => {
    const shape = { fields: [{ name: 'title', type: 'text' as const, description: '' }], schema: null }
    const format = replyFormat({ name: 'Log', shape: { ...shape, action: { kind: 'shortcut', shortcut: 'Log it' } } })
    expect(format?.action).toEqual({ kind: 'shortcut', shortcut: 'Log it' })
    expect(replyFormat({ name: 'Plain', shape })).not.toHaveProperty('action')
    const choices = shapeChoices([{ name: 'Log', shape }])
    expect(choices.map((c) => c.name)).toEqual(['Log', 'Event', 'Contact', 'Reminder'])
    // Strict modes take them as they are.
    for (const built of BUILT_IN_SHAPES) expect(strictSchema(built.schema)).toBe(true)
    expect(BUILT_IN_SHAPES.map((s) => actionLabel(s.action!))).toEqual([
      'Add to Calendar',
      'Add to Contacts',
      'Add to Reminders',
    ])
  })
})
