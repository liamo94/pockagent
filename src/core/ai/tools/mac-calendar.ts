import { z } from 'zod'
import type { EventKit, MacEvent, MacReminder } from '../harness/helper/event-kit'
import { endAfter, readWhen, type When } from '../reply-actions'
import { defineTool, type Tool } from './tool'

/**
 * Your calendar and reminders as tools (9.10), through EventKit in the helper. Each is offered once
 * you turn it on in Settings → Tools, which is when macOS asks. Reading doesn't ask; adding asks on
 * the card, showing what it adds; nothing is changed or deleted. An event can be an invite someone
 * else wrote, so what Calendar returns is outside text (9.19); reminders are your own.
 *
 * A model doesn't know today's date (pockagent's system prompt leaves it out so the prompt cache
 * holds), so both reading tools start with it, and the adding tools say to read first when unsure.
 * See docs/concepts/tools.md.
 */

/** The longest range calendar_events reads at once. */
export const MAX_DAYS = 366

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad = (n: number): string => String(n).padStart(2, '0')

/** "Mon 14 Dec 2026". */
export const dayText = (d: Date): string =>
  `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
/** "13:00". */
const timeText = (d: Date): string => `${pad(d.getHours())}:${pad(d.getMinutes())}`
/** "2026-12-14". */
const isoDay = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** What the reading tools start with: the Mac's date, time and time zone now. */
export function nowLine(now: Date): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return `Now: ${dayText(now)}, ${timeText(now)} (${isoDay(now)}, ${zone}). Times below are local.`
}

/** A day's start, local time, from "YYYY-MM-DD". */
const startOfDay = (day: string): Date => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y!, m! - 1, d!)
}

/** "Mon 14 Dec 2026, 13:00–14:00", "Mon 14 Dec 2026, all day", or across days. */
export function eventWhen(event: Pick<MacEvent, 'start' | 'end' | 'allDay'>): string {
  const start = new Date(event.start)
  const end = new Date(event.end)
  if (event.allDay) {
    // EventKit ends an all-day event at the start of the day after, or late on its last day.
    const last = new Date(end.getTime() - 1)
    return isoDay(last) === isoDay(start)
      ? `${dayText(start)}, all day`
      : `${dayText(start)} – ${dayText(last)}, all day`
  }
  return isoDay(end) === isoDay(start)
    ? `${dayText(start)}, ${timeText(start)}–${timeText(end)}`
    : `${dayText(start)}, ${timeText(start)} – ${dayText(end)}, ${timeText(end)}`
}

const oneLine = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max)}…` : flat
}

function eventLine(event: MacEvent): string {
  return [
    `- ${eventWhen(event)} · ${event.title || '(no title)'} (${event.calendar})`,
    event.location && `at ${oneLine(event.location, 120)}`,
    event.notes && `notes: ${oneLine(event.notes, 200)}`,
  ]
    .filter(Boolean)
    .join(' · ')
}

const PRIORITY: Record<number, string> = { 1: 'high', 5: 'medium', 9: 'low' }

function reminderLine(reminder: MacReminder): string {
  const due =
    reminder.due !== undefined
      ? `due ${dayText(new Date(reminder.due))}${reminder.dueHasTime ? `, ${timeText(new Date(reminder.due))}` : ''}`
      : ''
  const priority = PRIORITY[reminder.priority] ?? (reminder.priority ? 'high' : '')
  return [
    `- ${reminder.title || '(no title)'} (${reminder.list})`,
    due,
    priority && `${priority} priority`,
    reminder.notes && `notes: ${oneLine(reminder.notes, 200)}`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** A start and end as EventKit takes them: an hour long without an end, a day for an all-day one. */
export function eventTimes(start: When, end: When | null): { start: number; end: number; allDay: boolean } {
  const fits = endAfter(start, end)
  if ('day' in start) {
    const last = fits && 'day' in fits ? fits.day : start.day
    // Late on its last day: EventKit keeps an all-day event to the days it touches.
    return { start: startOfDay(start.day).getTime(), end: startOfDay(last).getTime() + 86_399_000, allDay: true }
  }
  const to = fits && 'at' in fits ? fits.at.getTime() : start.at.getTime() + 60 * 60_000
  return { start: start.at.getTime(), end: to, allDay: false }
}

/** `text` as a When, or why it isn't one, in the model's terms. */
function whenOf(text: string, what: string): When {
  const when = readWhen(text.trim())
  if (!when)
    throw new Error(`“${text}” isn’t a ${what} pockagent can read. Write it as YYYY-MM-DDTHH:MM or YYYY-MM-DD.`)
  return when
}

const DATES =
  'Write dates as YYYY-MM-DD and times as YYYY-MM-DDTHH:MM, in the user’s local time. If you don’t know today’s date, read first: the result starts with it.'

export function calendarTools(deps: { eventKit: EventKit; now?: () => Date }): Tool[] {
  const now = deps.now ?? (() => new Date())
  const read = defineTool({
    name: 'calendar_events',
    description:
      'Reads the events in the user’s calendars (all of them) between two days, inclusive. Leave `from` out to start ' +
      `today. The result starts with today’s date and time. At most ${MAX_DAYS} days at once.`,
    inputSchema: z.object({
      from: z.string().optional().describe('The first day, YYYY-MM-DD. Today when left out.'),
      to: z.string().optional().describe('The last day, YYYY-MM-DD. The same as `from` when left out.'),
    }),
    needsApproval: false,
    // Invites are written by other people.
    readsOutside: true,
    describe: ({ from, to }: { from?: string; to?: string }) =>
      `Read your calendar${from ? ` from ${from}${to && to !== from ? ` to ${to}` : ''}` : ''}`,
    execute: async ({ from, to }: { from?: string; to?: string }) => {
      const today = isoDay(now())
      const day = (text: string | undefined, fallback: string): string => {
        const value = text?.trim() || fallback
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`“${value}” isn’t a day: write it as YYYY-MM-DD.`)
        return value
      }
      const first = day(from, today)
      const last = day(to, first)
      const start = startOfDay(first)
      const end = new Date(startOfDay(last).getTime())
      end.setDate(end.getDate() + 1)
      if (end <= start) throw new Error('`to` comes before `from`.')
      if ((end.getTime() - start.getTime()) / 86_400_000 > MAX_DAYS + 1)
        throw new Error(`That’s more than ${MAX_DAYS} days: read a shorter range.`)
      const found = await deps.eventKit.events(start.getTime(), end.getTime())
      const range = first === last ? dayText(start) : `${dayText(start)} to ${dayText(startOfDay(last))}`
      return [
        nowLine(now()),
        `Calendars: ${found.calendars.join(', ') || 'none'}.`,
        found.events.length ? `Events ${range}:` : `No events ${range}.`,
        ...found.events.map(eventLine),
        ...(found.more ? [`…and ${found.more} more: read a shorter range to see them.`] : []),
      ].join('\n')
    },
  })
  const add = defineTool({
    name: 'add_calendar_event',
    forPeople: { title: 'Add calendar events', about: 'A model adds an event to your calendar' },
    description:
      'Adds an event to the user’s calendar: their default one unless `calendar` names one of theirs. The user is ' +
      `asked first, seeing what it adds. Without an end it lasts an hour (all day for a date). ${DATES}`,
    inputSchema: z.object({
      title: z.string().describe('What it is.'),
      start: z.string().describe('When it starts: YYYY-MM-DDTHH:MM, or YYYY-MM-DD for an all-day event.'),
      end: z.string().optional().describe('When it ends, written the same way as start.'),
      location: z.string().optional(),
      notes: z.string().optional(),
      calendar: z.string().optional().describe('The name of one of the user’s calendars.'),
    }),
    needsApproval: true,
    describe: ({ title, start }: { title: string; start: string }) => {
      const when = readWhen(start.trim())
      const at = when ? eventWhen({ ...eventTimes(when, null) }).replace(/–\d\d:\d\d$/, '') : start
      return `Add “${title.trim()}” to your calendar, ${at}`
    },
    execute: async (input: {
      title: string
      start: string
      end?: string
      location?: string
      notes?: string
      calendar?: string
    }) => {
      if (!input.title.trim()) throw new Error('The event needs a title.')
      const start = whenOf(input.start, 'start')
      const end = input.end?.trim() ? whenOf(input.end, 'end') : null
      const times = eventTimes(start, end)
      const added = await deps.eventKit.addEvent({
        title: input.title.trim(),
        ...times,
        ...(input.location?.trim() && { location: input.location.trim() }),
        ...(input.notes?.trim() && { notes: input.notes.trim() }),
        ...(input.calendar?.trim() && { calendar: input.calendar.trim() }),
      })
      const note = end && !endAfter(start, end) ? ' (its end didn’t fit its start, so it takes the usual length)' : ''
      return `Added “${input.title.trim()}” to ${added.calendar}: ${eventWhen(times)}${note}.`
    },
  })
  return [read, add]
}

export function reminderTools(deps: { eventKit: EventKit; now?: () => Date }): Tool[] {
  const now = deps.now ?? (() => new Date())
  const list = defineTool({
    name: 'list_reminders',
    description:
      'Lists the user’s open reminders, soonest due first: all their lists, or one by name. The result starts with ' +
      'today’s date and time, and names their lists.',
    inputSchema: z.object({
      list: z.string().optional().describe('One list’s name. All lists when left out.'),
    }),
    needsApproval: false,
    describe: ({ list }: { list?: string }) => (list ? `Read your “${list}” reminders` : 'Read your reminders'),
    execute: async ({ list }: { list?: string }) => {
      const found = await deps.eventKit.reminders(list?.trim() || undefined)
      return [
        nowLine(now()),
        `Lists: ${found.lists.join(', ') || 'none'}.`,
        found.reminders.length ? 'Open reminders:' : 'No open reminders.',
        ...found.reminders.map(reminderLine),
        ...(found.more ? [`…and ${found.more} more.`] : []),
      ].join('\n')
    },
  })
  const add = defineTool({
    name: 'add_reminder',
    forPeople: { title: 'Add reminders', about: 'A model adds a reminder to your list' },
    description:
      'Adds a reminder to the user’s Reminders: their default list unless `list` names one of theirs. The user is ' +
      `asked first, seeing what it adds. ${DATES}`,
    inputSchema: z.object({
      title: z.string().describe('What to be reminded of.'),
      due: z.string().optional().describe('When it’s due: YYYY-MM-DDTHH:MM, or YYYY-MM-DD for a day.'),
      notes: z.string().optional(),
      list: z.string().optional().describe('The name of one of the user’s lists.'),
    }),
    needsApproval: true,
    describe: ({ title, due }: { title: string; due?: string }) =>
      `Add the reminder “${title.trim()}”${due?.trim() ? `, due ${due.trim().replace('T', ' ')}` : ''}`,
    execute: async (input: { title: string; due?: string; notes?: string; list?: string }) => {
      const added = await addReminderFrom(deps.eventKit, input)
      return `Added “${input.title.trim()}” to ${added.list}${added.due ? `, due ${added.due}` : ''}.`
    },
  })
  return [list, add]
}

/**
 * Adds a reminder from text fields, as add_reminder and a card's Add to Reminders (9.22) both do.
 * Resolves to its ID, its list and when it's due, in words.
 */
export async function addReminderFrom(
  eventKit: EventKit,
  input: { title: string; due?: string; notes?: string; list?: string },
): Promise<{ id: string; list: string; due: string }> {
  const title = input.title.trim()
  if (!title) throw new Error('The reminder needs a title.')
  const due = input.due?.trim() ? whenOf(input.due, 'due date') : null
  const at =
    due &&
    ('day' in due
      ? { due: startOfDay(due.day).getTime(), dueHasTime: false }
      : { due: due.at.getTime(), dueHasTime: true })
  const added = await eventKit.addReminder({
    title,
    ...at,
    ...(input.notes?.trim() && { notes: input.notes.trim() }),
    ...(input.list?.trim() && { list: input.list.trim() }),
  })
  const dueText = at ? `${dayText(new Date(at.due))}${at.dueHasTime ? `, ${timeText(new Date(at.due))}` : ''}` : ''
  return { ...added, due: dueText }
}
