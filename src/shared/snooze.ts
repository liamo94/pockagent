import { dateFormat } from './format'
import { locale } from './locale'

/**
 * Snoozing a chat, as with an email: it leaves the list for Snoozed and comes back at a time you
 * pick, at the top, unread, with a notification. Main wakes it (core/chats/snoozes.ts); this is
 * the times on offer, reading one you type, and saying when one is.
 */

/** One of Snooze's times: what the menu calls it, and when that is, in words `snoozeAt` reads. */
export interface SnoozeTime {
  name: string
  when: string
}

/** What Snooze offers until you change it in Settings → Chat. */
export const DEFAULT_SNOOZE_TIMES: SnoozeTime[] = [
  { name: 'Later today', when: 'in 3 hours' },
  { name: 'This evening', when: 'today 18:00' },
  { name: 'Tomorrow morning', when: 'tomorrow 9:00' },
  { name: 'This weekend', when: 'this weekend' },
  { name: 'Next week', when: 'monday 9:00' },
]

/** How many times Settings keeps, and how long a name or a time can be. */
export const MAX_SNOOZE_TIMES = 12
export const SNOOZE_NAME_MAX = 40
export const SNOOZE_WHEN_MAX = 60

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** The furthest ahead a snooze can be: ten years. */
const MAX_AHEAD = 10 * 366 * 24 * HOUR

/** The time a day starts at when you name the day alone: "tomorrow" is tomorrow at 9. */
const MORNING = 9

const UNITS: Record<string, number> = {
  m: MINUTE,
  min: MINUTE,
  mins: MINUTE,
  minute: MINUTE,
  minutes: MINUTE,
  h: HOUR,
  hr: HOUR,
  hrs: HOUR,
  hour: HOUR,
  hours: HOUR,
  d: 24 * HOUR,
  day: 24 * HOUR,
  days: 24 * HOUR,
  w: 7 * 24 * HOUR,
  wk: 7 * 24 * HOUR,
  week: 7 * 24 * HOUR,
  weeks: 7 * 24 * HOUR,
}

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** "mon", "monday", "tues", "thurs" → 1, 1, 2, 4. */
function weekday(word: string): number | null {
  if (word.length < 3) return null
  const at = WEEKDAYS.findIndex((d) => word.startsWith(d))
  if (at === -1) return null
  const full = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][at]!
  return full.startsWith(word) || ['tues', 'weds', 'thur', 'thurs'].includes(word) ? at : null
}

/** "jan", "january", "sept" → 0, 0, 8. */
function month(word: string): number | null {
  if (word.length < 3) return null
  const at = MONTHS.findIndex((m) => word.startsWith(m))
  if (at === -1) return null
  const full = [
    'january',
    'february',
    'march',
    'april',
    'may',
    'june',
    'july',
    'august',
    'september',
    'october',
    'november',
    'december',
  ][at]!
  return full.startsWith(word) || word === 'sept' ? at : null
}

/** `table[word]`, but only its own words: "constructor" isn't a unit or a time of day. */
const own = <T>(table: Record<string, T>, word: string): T | undefined =>
  Object.hasOwn(table, word) ? table[word] : undefined

/** A time of day. */
type Clock = [hours: number, minutes: number]

/** Words for a time of day: "morning" is 9:00. */
const TIMES_OF_DAY: Record<string, Clock> = {
  morning: [MORNING, 0],
  noon: [12, 0],
  midday: [12, 0],
  afternoon: [14, 0],
  evening: [18, 0],
  tonight: [20, 0],
  night: [20, 0],
  midnight: [0, 0],
}

/** "9", "9am", "9:30", "21.15", "9.30 pm", "noon" → [hours, minutes], or null. */
function timeOfDay(text: string): Clock | null {
  const word = own(TIMES_OF_DAY, text)
  if (word) return word
  const m = /^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a|p)?$/.exec(text)
  if (!m) return null
  let hours = Number(m[1])
  const minutes = m[2] ? Number(m[2]) : 0
  const half = m[3]?.[0]
  if (minutes > 59) return null
  if (half) {
    if (hours < 1 || hours > 12) return null
    hours = (hours % 12) + (half === 'p' ? 12 : 0)
  } else if (hours > 23) return null
  return [hours, minutes]
}

const startOfDay = (time: number): Date => {
  const d = new Date(time)
  d.setHours(0, 0, 0, 0)
  return d
}

/** `day` (a midnight) plus `days`, by the calendar, so a clock change doesn't move the time. */
const addDays = (day: Date, days: number): Date => {
  const d = new Date(day)
  d.setDate(d.getDate() + days)
  return d
}

const at = (day: Date, [hours, minutes]: Clock): number => {
  const d = new Date(day)
  d.setHours(hours, minutes, 0, 0)
  return d.getTime()
}

/**
 * A day you name: "today", "tomorrow", "saturday" (the next one after today; "next saturday" too),
 * "2 jan", "jan 2", "2 january 2028", "2027-01-02" or "2/1" (day first). A date with no year
 * that's gone this year, or is today but `time` on it has, is next year's. Null when it isn't one.
 */
function namedDay(text: string, now: number, time: Clock): Date | null {
  const today = startOfDay(now)
  if (text === 'today') return today
  if (text === 'tomorrow' || text === 'tmrw' || text === 'tmr') return addDays(today, 1)
  const day = weekday(text.replace(/^(next|this|on)\s+/, ''))
  if (day !== null) return addDays(today, ((day - today.getDay() + 6) % 7) + 1)
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text)
  if (iso) return calendarDay(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
  const slash = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(text)
  if (slash) return dateIn(Number(slash[1]), Number(slash[2]) - 1, slash[3], now, time)
  const words = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)(?:\s+(\d{4}))?$/.exec(text)
  if (words) {
    const m = month(words[2]!)
    return m === null ? null : dateIn(Number(words[1]), m, words[3], now, time)
  }
  const monthFirst = /^([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?$/.exec(text)
  if (monthFirst) {
    const m = month(monthFirst[1]!)
    return m === null ? null : dateIn(Number(monthFirst[2]), m, monthFirst[3], now, time)
  }
  return null
}

/** A real date, or null for 31 February. */
function calendarDay(year: number, monthIndex: number, day: number): Date | null {
  const d = new Date(year, monthIndex, day)
  return d.getFullYear() === year && d.getMonth() === monthIndex && d.getDate() === day ? d : null
}

/** That day and month in `year`; without one, this year's, or next year's once `time` has gone. */
function dateIn(day: number, monthIndex: number, year: string | undefined, now: number, time: Clock): Date | null {
  if (year) return calendarDay(year.length === 2 ? 2000 + Number(year) : Number(year), monthIndex, day)
  const thisYear = new Date(now).getFullYear()
  const date = calendarDay(thisYear, monthIndex, day)
  if (date && at(date, time) >= now + MINUTE) return date
  return calendarDay(thisYear + 1, monthIndex, day)
}

/**
 * When a snooze time in words is, from `now`, or null when it can't be read or is already gone.
 * Reads "in 3 hours" (or "3h", "in 20 min", "in a day"), a day ("tomorrow", "friday",
 * "2 jan"), a time ("18:00", "6pm", "noon") or both ("tomorrow 9am", "fri at 14:30"), and a few
 * phrases ("later today", "this evening", "this weekend", "next week"). A day alone is at 9:00; a
 * time alone is today's, or tomorrow's once it's gone.
 */
export function snoozeAt(words: string, now: number): number | null {
  const text = words
    .toLowerCase()
    .replace(/[\s,]+/g, ' ')
    .trim()
    .replace(/^(until|till|til|for)\s+/, '')
  if (!text) return null
  // Every answer goes through here: a minute ahead at least, so it isn't gone before you pick it,
  // and not past what a date can hold.
  const future = (time: number | null): number | null => (time !== null && snoozeable(time, now) ? time : null)

  const rel = /^(?:in\s+)?(an?|\d+(?:\.\d+)?)\s*([a-z]+)$/.exec(text)
  const unit = rel ? own(UNITS, rel[2]!) : undefined
  if (rel && unit && (text.startsWith('in ') || /^\d/.test(text))) {
    const n = rel[1]!.startsWith('a') ? 1 : Number(rel[1])
    return future(now + Math.round(n * unit))
  }

  const today = startOfDay(now)
  switch (text) {
    case 'later':
    case 'later today':
      return future(now + 3 * HOUR)
    case 'this evening':
      return future(at(today, TIMES_OF_DAY.evening!))
    // Tonight is today's, never tomorrow night.
    case 'tonight':
      return future(at(today, TIMES_OF_DAY.tonight!))
    case 'this weekend':
    case 'weekend':
      return future(weekend(today, now))
    case 'next week':
      return snoozeAt('monday', now)
    case 'tomorrow morning':
      return future(at(addDays(today, 1), [MORNING, 0]))
  }

  // A time alone: today's, or tomorrow's once it's gone (or within the minute).
  const time = timeOfDay(text.replace(/^at\s+/, ''))
  if (time) {
    const todays = at(today, time)
    return future(todays >= now + MINUTE ? todays : at(addDays(today, 1), time))
  }

  // A day, then maybe a time ("tomorrow 9am", "fri at 14:30", "2 jan 18:00", "tomorrow evening").
  const parts = text.split(' ')
  for (let split = parts.length; split >= 1; split--) {
    const rest = parts
      .slice(split)
      .join(' ')
      .replace(/^at\s+/, '')
    const when: Clock | null = rest ? timeOfDay(rest) : [MORNING, 0]
    const day = namedDay(parts.slice(0, split).join(' '), now, when ?? [MORNING, 0])
    if (!day) continue
    if (!when) return null
    return future(at(day, when))
  }
  return null
}

/**
 * A time a chat can be snoozed until: a real moment after `now`, at most ten years on. The parser
 * asks for a minute ahead besides; main, which gets times picked a moment after they were worked
 * out, only that it's still ahead.
 */
export const snoozeable = (time: number, now: number, ahead = MINUTE): boolean =>
  Number.isFinite(time) && time >= now + ahead && time <= now + MAX_AHEAD

/**
 * "This weekend" at 9:00: Saturday's during the week; on a Saturday, today's if it's still ahead,
 * else Sunday's; on a Sunday, today's, or none once it's gone.
 */
function weekend(today: Date, now: number): number | null {
  const day = today.getDay()
  const nine = (d: Date): number => at(d, [MORNING, 0])
  if (day === 6) return nine(today) >= now + MINUTE ? nine(today) : nine(addDays(today, 1))
  if (day === 0) return nine(today) >= now + MINUTE ? nine(today) : null
  return nine(addDays(today, 6 - day))
}

/** The times to offer now: each that can be read and hasn't gone, and not two at one moment. */
export function snoozeChoices(times: SnoozeTime[], now: number): (SnoozeTime & { at: number })[] {
  const seen = new Set<number>()
  return times.flatMap((time) => {
    const when = snoozeAt(time.when, now)
    // A minute's grace, so "today 18:00" isn't offered at 17:59:30.
    if (when === null || when < now + MINUTE || seen.has(when)) return []
    seen.add(when)
    return [{ ...time, at: when }]
  })
}

const sameDay = (a: number, b: number): boolean => startOfDay(a).getTime() === startOfDay(b).getTime()
const daysFrom = (now: number, time: number): number =>
  Math.round((startOfDay(time).getTime() - startOfDay(now).getTime()) / (24 * HOUR))

const clock = (time: number): string => dateFormat(locale(), { hour: 'numeric', minute: '2-digit' }).format(time)

/** "Today, 18:00", "Tomorrow, 09:00", "Sat, 09:00", "Mon 11 Jan, 09:00", "11 Jan 2028, 09:00". */
export function snoozeLabel(time: number, now = Date.now()): string {
  const days = daysFrom(now, time)
  const day =
    days === 0
      ? 'Today'
      : days === 1
        ? 'Tomorrow'
        : days > 1 && days < 7
          ? dateFormat(locale(), { weekday: 'short' }).format(time)
          : new Date(time).getFullYear() === new Date(now).getFullYear()
            ? dateFormat(locale(), { weekday: 'short', day: 'numeric', month: 'short' }).format(time)
            : dateFormat(locale(), { day: 'numeric', month: 'short', year: 'numeric' }).format(time)
  return `${day}, ${clock(time)}`
}

/** When it comes back, short enough for the end of a sidebar row: "18:00", "Sat", "11 Jan". */
export function snoozeShort(time: number, now = Date.now()): string {
  if (sameDay(time, now)) return clock(time)
  const days = daysFrom(now, time)
  if (days > 0 && days < 7) return dateFormat(locale(), { weekday: 'short' }).format(time)
  return dateFormat(locale(), { day: 'numeric', month: 'short' }).format(time)
}
