import { randomUUID } from 'node:crypto'
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ActResult, ShapeAction } from '@shared/types'

/**
 * Acting on a structured reply (9.22). A reply shape makes a reply data, so its card can hand that
 * data to an app: an event to Calendar as an `.ics` file, a contact to Contacts as a `.vcf`, which
 * each app opens in its own Add dialog, so nothing is added without you seeing it. Reminders opens
 * no file, so a reminder is added through EventKit (9.10) at once, and the toast has Undo. The fields are
 * found by name ("title", "start", "email"…), so a shape of your own works as the built-in ones do.
 * See docs/concepts/structured-output.md.
 */

type Data = Record<string, unknown>

/** A field's name with its case and punctuation gone: "Start time" and "start_time" are "starttime". */
const plain = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '')

/** The first field whose name is one of `names`, as text (a list joined), or '' when there's none. */
function pick(data: Data, names: string[]): string {
  for (const want of names) {
    const key = Object.keys(data).find((k) => plain(k) === want)
    if (key === undefined) continue
    const value = data[key]
    const text = Array.isArray(value) ? value.map(String).join(', ') : value == null ? '' : String(value)
    if (text.trim()) return text.trim()
  }
  return ''
}

/** Every value of the first field named one of `names`, a list kept as a list. */
function pickAll(data: Data, names: string[]): string[] {
  for (const want of names) {
    const key = Object.keys(data).find((k) => plain(k) === want)
    if (key === undefined) continue
    const value = data[key]
    const all = (Array.isArray(value) ? value : [value]).map((v) => (v == null ? '' : String(v).trim()))
    if (all.some(Boolean)) return all.filter(Boolean)
  }
  return []
}

/** When an event happens: a day (all day), or a time of day, in local time unless it said otherwise. */
export type When = { day: string } | { at: Date; utc: boolean }

/** "2026-12-14", "2026-12-14T15:00", "2026-12-14T15:00Z" and what Date reads, as a When. */
export function readWhen(text: string): When | null {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (day) return { day: text }
  const utc = /(Z|[+-]\d{2}:?\d{2})$/.test(text)
  const at = new Date(text)
  return Number.isNaN(at.getTime()) ? null : { at, utc }
}

/**
 * `end`, if it goes with `start`: both days or both times, and not before it. A day with a time, or
 * an end before the start, would make a file Calendar refuses, so the event takes its usual length.
 */
export function endAfter(start: When, end: When | null): When | null {
  if (!end || 'day' in start !== 'day' in end) return null
  if ('day' in start && 'day' in end) return end.day >= start.day ? end : null
  return 'at' in start && 'at' in end && end.at.getTime() > start.at.getTime() ? end : null
}

export interface CalendarEvent {
  title: string
  start: When
  end: When | null
  location: string
  notes: string
}

/** The event in a reply's data, or why it can't be one. */
export function eventFrom(data: Data): CalendarEvent {
  const title = pick(data, ['title', 'name', 'summary', 'event', 'what', 'subject'])
  const startText = pick(data, ['start', 'starts', 'startdate', 'starttime', 'begin', 'date', 'when', 'datetime'])
  if (!startText) throw new Error('The reply has no start for the event (a field named start, date or when).')
  const start = readWhen(startText)
  if (!start) throw new Error(`Calendar can’t read “${startText}” as a date. Ask for it as YYYY-MM-DDTHH:MM.`)
  const endText = pick(data, ['end', 'ends', 'enddate', 'endtime', 'finish', 'until'])
  return {
    title: title || 'Event',
    start,
    end: endText ? endAfter(start, readWhen(endText)) : null,
    location: pick(data, ['location', 'place', 'where', 'venue', 'address']),
    notes: pick(data, ['notes', 'note', 'description', 'details', 'agenda']),
  }
}

/** Text as iCalendar and vCard take it: backslashes, semicolons, commas and line breaks escaped. */
const escape = (text: string): string =>
  text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')

/** Long lines folded at 75 characters, each going on with a space, as both formats ask. */
const fold = (line: string): string => line.match(/.{1,74}/gu)?.join('\r\n ') ?? line

const pad = (n: number): string => String(n).padStart(2, '0')
const stamp = (d: Date, utc: boolean): string =>
  utc
    ? `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
    : `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
const dayAfter = (day: string): string => {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

/** `key:value` for a time: a day as a date, a local time as floating (the Mac's own time zone). */
function whenLine(key: string, when: When): string {
  if ('day' in when) return `${key};VALUE=DATE:${when.day.replace(/-/g, '')}`
  return `${key}:${stamp(when.at, when.utc)}`
}

/**
 * The event as an iCalendar file, for Calendar's Add dialog. One with no end lasts an hour, or the
 * day for an all-day one.
 */
export function icsOf(event: CalendarEvent, now = new Date()): string {
  const end: When =
    event.end ??
    ('day' in event.start
      ? { day: dayAfter(event.start.day) }
      : { at: new Date(event.start.at.getTime() + 60 * 60_000), utc: event.start.utc })
  // An all-day event's end is the day after its last.
  const ends = 'day' in end && 'day' in event.start && event.end ? { day: dayAfter(end.day) } : end
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//pockagent//EN',
    'BEGIN:VEVENT',
    `UID:${randomUUID()}@pockagent`,
    `DTSTAMP:${stamp(now, true)}`,
    whenLine('DTSTART', event.start),
    whenLine('DTEND', ends),
    `SUMMARY:${escape(event.title)}`,
    ...(event.location ? [`LOCATION:${escape(event.location)}`] : []),
    ...(event.notes ? [`DESCRIPTION:${escape(event.notes)}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  return `${lines.map(fold).join('\r\n')}\r\n`
}

export interface Contact {
  first: string
  last: string
  phones: string[]
  emails: string[]
  company: string
  jobTitle: string
  address: string
  birthday: string
  url: string
  notes: string
}

/** The contact in a reply's data, or why it can't be one. */
export function contactFrom(data: Data): Contact {
  let first = pick(data, ['firstname', 'givenname', 'first'])
  let last = pick(data, ['lastname', 'surname', 'familyname', 'last'])
  const name = pick(data, ['name', 'fullname', 'contact', 'person'])
  if (!first && !last && name) {
    const words = name.split(/\s+/)
    last = words.length > 1 ? words.pop()! : ''
    first = words.join(' ')
  }
  const company = pick(data, ['company', 'organization', 'organisation', 'org', 'employer'])
  if (!first && !last && !company) throw new Error('The reply has no name for the contact (a field named name).')
  return {
    first,
    last,
    phones: pickAll(data, ['phone', 'phones', 'phonenumber', 'phonenumbers', 'mobile', 'tel', 'telephone']),
    emails: pickAll(data, ['email', 'emails', 'emailaddress', 'emailaddresses', 'mail']),
    company,
    jobTitle: pick(data, ['jobtitle', 'role', 'position', 'job']),
    address: pick(data, ['address', 'postaladdress', 'homeaddress']),
    birthday: /^\d{4}-\d{2}-\d{2}$/.test(pick(data, ['birthday', 'birthdate', 'dob']))
      ? pick(data, ['birthday', 'birthdate', 'dob'])
      : '',
    url: pick(data, ['website', 'url', 'link', 'homepage']),
    notes: pick(data, ['notes', 'note', 'description']),
  }
}

/** The contact as a vCard (3.0, which Contacts reads), for its import dialog. */
export function vcardOf(contact: Contact): string {
  const full = [contact.first, contact.last].filter(Boolean).join(' ') || contact.company
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `N:${escape(contact.last)};${escape(contact.first)};;;`,
    `FN:${escape(full)}`,
    ...(contact.company ? [`ORG:${escape(contact.company)}`] : []),
    ...(contact.jobTitle ? [`TITLE:${escape(contact.jobTitle)}`] : []),
    ...contact.phones.map((phone) => `TEL;TYPE=CELL:${escape(phone)}`),
    ...contact.emails.map((email) => `EMAIL;TYPE=INTERNET:${escape(email)}`),
    // The whole address as its street, since a reply gives it on one line.
    ...(contact.address ? [`ADR;TYPE=HOME:;;${escape(contact.address)};;;;`] : []),
    ...(contact.birthday ? [`BDAY:${contact.birthday}`] : []),
    ...(contact.url ? [`URL:${escape(contact.url)}`] : []),
    ...(contact.notes ? [`NOTE:${escape(contact.notes)}`] : []),
    'END:VCARD',
  ]
  return `${lines.map(fold).join('\r\n')}\r\n`
}

/** The reminder in a reply's data, as text fields, or why it can't be one. */
export function reminderFrom(data: Data): { title: string; due: string; notes: string; list: string } {
  const title = pick(data, ['title', 'name', 'reminder', 'task', 'todo', 'what', 'summary', 'subject'])
  if (!title) throw new Error('The reply has no title for the reminder (a field named title).')
  return {
    title,
    due: pick(data, ['due', 'duedate', 'dueat', 'when', 'date', 'deadline', 'by', 'start']),
    notes: pick(data, ['notes', 'note', 'description', 'details']),
    list: pick(data, ['list', 'listname']),
  }
}

/** What running an action needs: opening a file in an app, and running a shortcut. Injected in tests. */
export interface ActionDeps {
  /** Where the files for the apps go. */
  dir: string
  /** Opens `file` in `app` (`open -a`). */
  open: (file: string, app: string) => Promise<void>
  /** Runs your shortcut with `input`, resolving to what it gives back. */
  runShortcut: (name: string, input: string) => Promise<string>
  /** Adds a reminder through EventKit (9.10), resolving to its ID, list and due date in words. */
  addReminder?: (fields: {
    title: string
    due: string
    notes: string
    list: string
  }) => Promise<{ id: string; list: string; due: string }>
  now?: () => Date
}

/** The files for the apps are kept a day, for the app to read, then cleared. */
const KEPT_MS = 24 * 60 * 60_000

/**
 * Does a structured reply's action with its data (9.22). Resolves to what to tell you: that the app
 * has it open to add, that the reminder was added (with its ID, for Undo), or what the shortcut gave
 * back.
 */
export async function actOn(action: ShapeAction, data: Data, deps: ActionDeps): Promise<ActResult> {
  if (action.kind === 'shortcut') {
    const said = await deps.runShortcut(action.shortcut, JSON.stringify(data, null, 2))
    return { said: `“${action.shortcut}” ran. ${said}` }
  }
  if (action.kind === 'reminders') {
    if (!deps.addReminder) throw new Error('Reminders can only be used on a Mac.')
    const fields = reminderFrom(data)
    const added = await deps.addReminder(fields)
    return {
      said: `Added “${fields.title}” to ${added.list}${added.due ? `, due ${added.due}` : ''}.`,
      reminderId: added.id,
    }
  }
  await mkdir(deps.dir, { recursive: true })
  const now = deps.now?.() ?? new Date()
  for (const name of await readdir(deps.dir)) {
    const at = join(deps.dir, name)
    if ((await stat(at)).mtimeMs < now.getTime() - KEPT_MS) await rm(at, { force: true })
  }
  const id = randomUUID().slice(0, 8)
  if (action.kind === 'calendar') {
    const event = eventFrom(data)
    const file = join(deps.dir, `event-${id}.ics`)
    await writeFile(file, icsOf(event, now))
    await deps.open(file, 'Calendar')
    return { said: `Calendar has “${event.title}” open to add.` }
  }
  const contact = contactFrom(data)
  const file = join(deps.dir, `contact-${id}.vcf`)
  await writeFile(file, vcardOf(contact))
  await deps.open(file, 'Contacts')
  return {
    said: `Contacts has ${[contact.first, contact.last].filter(Boolean).join(' ') || contact.company} open to add.`,
  }
}
