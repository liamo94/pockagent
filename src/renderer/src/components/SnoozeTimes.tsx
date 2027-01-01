import { PlusIcon, XIcon } from 'lucide-react'
import { useState } from 'react'
import type { Settings } from '@shared/settings'
import {
  DEFAULT_SNOOZE_TIMES,
  MAX_SNOOZE_TIMES,
  SNOOZE_NAME_MAX,
  SNOOZE_WHEN_MAX,
  snoozeAt,
  snoozeLabel,
  type SnoozeTime,
} from '@shared/snooze'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Row } from './SettingsParts'

const same = (a: SnoozeTime[], b: SnoozeTime[]): boolean =>
  a.length === b.length && a.every((t, i) => t.name === b[i]!.name && t.when === b[i]!.when)

/** When a time in words next is, for the line under it, or why it can't be read. */
function whenText(words: string, now: number): { text: string; bad: boolean } {
  const at = snoozeAt(words, now)
  if (at !== null) return { text: `Next: ${snoozeLabel(at, now)}`, bad: false }
  // "today 18:00" after six: it reads, it's just gone for today.
  const midnight = new Date(now).setHours(0, 0, 0, 0)
  if (words.trim() && snoozeAt(words, midnight) !== null) return { text: 'Not offered again today', bad: false }
  return { text: 'Can’t read this time. Try “tomorrow 9am”, “friday 14:00” or “in 2 hours”.', bad: true }
}

/**
 * Settings → Chat → Snooze times: what Snooze offers (the row menu, ⌘K and the selection bar), in
 * this order. Each is a name and when in words, with when that next is underneath. A time that
 * can't be read isn't saved. Reset puts back the usual ones.
 */
export function SnoozeTimes({ times, update }: { times: SnoozeTime[]; update: (patch: Partial<Settings>) => void }) {
  // Drafts, so a half-typed time isn't saved (or thrown away) until the field is left.
  const [drafts, setDrafts] = useState<SnoozeTime[]>(times)
  // The times as last seen, and the last ones saved from here: only a change from elsewhere (Reset,
  // another window) replaces the drafts, so a row still being fixed isn't lost to a save.
  const [was, setWas] = useState(times)
  const [saved, setSaved] = useState<SnoozeTime[] | null>(null)
  if (!same(was, times)) {
    setWas(times)
    if (!saved || !same(saved, times)) setDrafts(times)
    setSaved(null)
  }
  // When Settings opened, for the "Next:" lines.
  const [now] = useState(Date.now)
  const save = (next: SnoozeTime[]): void => {
    setDrafts(next)
    const good = next.filter((t) => t.name.trim() && !whenText(t.when, now).bad)
    const tidy = good.map((t) => ({ name: t.name.trim(), when: t.when.trim() }))
    if (same(tidy, times)) return
    setSaved(tidy)
    update({ snoozeTimes: tidy })
  }
  const change = (i: number, patch: Partial<SnoozeTime>): void =>
    setDrafts(drafts.map((t, j) => (j === i ? { ...t, ...patch } : t)))
  return (
    <>
      <Row
        label="Snooze times"
        hint="What Snooze offers, in this order. Say when in words, like “in 3 hours”, “today 18:00” or “monday 9am”"
      >
        {!same(times, DEFAULT_SNOOZE_TIMES) && (
          <Button size="md" variant="outline" onClick={() => update({ snoozeTimes: DEFAULT_SNOOZE_TIMES })}>
            Reset
          </Button>
        )}
      </Row>
      <div className="flex flex-col gap-2 px-3.5 pb-2.5">
        {drafts.map((time, i) => {
          const when = whenText(time.when, now)
          return (
            <div key={i} className="flex items-start gap-2">
              <Input
                value={time.name}
                maxLength={SNOOZE_NAME_MAX}
                aria-label={`Name of snooze time ${i + 1}`}
                placeholder="Name"
                onChange={(e) => change(i, { name: e.target.value })}
                onBlur={() => save(drafts)}
                className="h-control-md w-36 shrink-0"
              />
              <div className="min-w-0 flex-1">
                <Input
                  value={time.when}
                  maxLength={SNOOZE_WHEN_MAX}
                  aria-label={`When for “${time.name || `snooze time ${i + 1}`}”`}
                  aria-invalid={when.bad || undefined}
                  placeholder="tomorrow 9am"
                  onChange={(e) => change(i, { when: e.target.value })}
                  onBlur={() => save(drafts)}
                  className="h-control-md w-full"
                />
                <div className={when.bad ? 'mt-1 text-xs text-destructive' : 'mt-1 text-xs text-muted-foreground'}>
                  {when.text}
                </div>
              </div>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={`Remove “${time.name || `snooze time ${i + 1}`}”`}
                title="Remove"
                onClick={() => save(drafts.filter((_, j) => j !== i))}
                className="mt-1"
              >
                <XIcon />
              </Button>
            </div>
          )
        })}
        {drafts.length < MAX_SNOOZE_TIMES && (
          <div>
            <Button size="md" variant="outline" onClick={() => setDrafts([...drafts, { name: '', when: '' }])}>
              <PlusIcon />
              Add a time
            </Button>
          </div>
        )}
      </div>
    </>
  )
}
