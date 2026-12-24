import { useEffect, useRef, useState } from 'react'
import { CheckIcon, CircleIcon, KeyRoundIcon, ListChecksIcon, MessageCircleQuestionIcon } from 'lucide-react'
import type { ChecklistItem } from '@shared/checklist'
import { questionsOf, type Question } from '@shared/questions'
import { SECRET_ANSWER, secretRequestOf } from '@shared/secret-request'
import type { ToolAnswer, ToolPart } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Input } from '@/components/ui/input'
import { api, reportErrors } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Markdown } from './Markdown'

/**
 * Cards for a harness asking you something other than a yes or no: its questions (Claude Code's
 * AskUserQuestion, Codex's request_user_input) and its plan (Claude Code's ExitPlanMode). Like the
 * approval card (9.1), the reply waits here until you answer or stop it.
 */

/** Sends an answer once; the card goes as the call moves on. */
function useAnswer(chatId: string, toolCallId: string): [boolean, (answer: ToolAnswer) => void] {
  const [sent, setSent] = useState(false)
  const send = (answer: ToolAnswer): void => {
    if (sent) return
    setSent(true)
    reportErrors(api.tools.answer(chatId, toolCallId, answer))
  }
  return [sent, send]
}

const CARD = 'rounded-lg border border-amber-500/50 bg-amber-500/5 text-xs'

/** The harness's questions, each with its options and a field for your own answer. */
export function QuestionCard({ chatId, part }: { chatId: string; part: ToolPart }) {
  const questions = questionsOf(part.toolName, part.input) ?? []
  const [sent, send] = useAnswer(chatId, part.toolCallId)
  const [picked, setPicked] = useState<Record<string, string[]>>({})
  const [written, setWritten] = useState<Record<string, string>>({})
  const answerOf = (q: Question): string[] => {
    const own = written[q.id]?.trim()
    return [...(picked[q.id] ?? []), ...(own ? [own] : [])]
  }
  const ready = questions.every((q) => answerOf(q).length > 0)
  const submit = (): void => {
    if (ready) send({ answers: Object.fromEntries(questions.map((q) => [q.id, answerOf(q)])) })
  }
  const pick = (q: Question, label: string): void => {
    setPicked((now) => {
      const was = now[q.id] ?? []
      const next = q.multiSelect ? (was.includes(label) ? was.filter((l) => l !== label) : [...was, label]) : [label]
      return { ...now, [q.id]: next }
    })
    // One question, one choice, nothing written: that's the answer.
    if (!q.multiSelect && questions.length === 1 && !written[q.id]?.trim()) {
      send({ answers: { [q.id]: [label] } })
    }
  }
  const firstRef = useRef<HTMLButtonElement>(null)
  useEffect(() => firstRef.current?.focus({ preventScroll: true }), [])
  return (
    <div
      role="group"
      aria-label="A question for you"
      className={CARD}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        send({ deny: true, reason: 'The user skipped the question.' })
      }}
    >
      <div className="flex items-center gap-1.5 px-2.5 py-1.5">
        <MessageCircleQuestionIcon className="size-3.5 text-amber-600 dark:text-amber-400" />
        <span>{questions.length === 1 ? 'A question for you' : `${questions.length} questions for you`}</span>
      </div>
      {questions.map((q, n) => (
        <fieldset key={q.id} className="space-y-1.5 border-t px-2.5 py-2" disabled={sent}>
          <legend className="sr-only">{q.question}</legend>
          <div className="flex items-baseline gap-1.5">
            {q.header && (
              <span className="shrink-0 rounded-sm bg-muted px-1 py-px text-2xs text-muted-foreground">{q.header}</span>
            )}
            <span className="text-sm">{q.question}</span>
          </div>
          {q.options.length > 0 && (
            <div className="flex flex-col gap-1" role={q.multiSelect ? 'group' : 'radiogroup'}>
              {q.options.map((o, i) => {
                const on = picked[q.id]?.includes(o.label) ?? false
                return (
                  <button
                    key={o.label}
                    ref={n === 0 && i === 0 ? firstRef : undefined}
                    type="button"
                    role={q.multiSelect ? 'checkbox' : 'radio'}
                    aria-checked={on}
                    onClick={() => pick(q, o.label)}
                    className={cn(
                      'flex flex-col items-start rounded-md border px-2 py-1 text-left hover:bg-muted/60',
                      on && 'border-brand bg-brand/10',
                    )}
                  >
                    <span className="font-medium">{o.label}</span>
                    {o.description && <span className="text-muted-foreground">{o.description}</span>}
                  </button>
                )
              })}
            </div>
          )}
          {q.other && (
            <Input
              type={q.secret ? 'password' : 'text'}
              value={written[q.id] ?? ''}
              onChange={(e) => setWritten((now) => ({ ...now, [q.id]: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  submit()
                }
              }}
              placeholder={q.options.length ? 'Or write your own answer' : 'Your answer'}
              aria-label={`Your own answer to: ${q.question}`}
              className="h-control-sm text-xs"
            />
          )}
        </fieldset>
      ))}
      <div className="flex items-center gap-1.5 border-t px-2.5 py-2">
        <Button size="sm" disabled={sent || !ready} onClick={submit}>
          Answer
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={sent}
          onClick={() => send({ deny: true, reason: 'The user skipped the question.' })}
        >
          Skip
        </Button>
      </div>
    </div>
  )
}

/**
 * A secret it needs for a command (request_secret): a token, a password, a one-time code. What you
 * type stays in pockagent, and goes into a file only while a command you allow reads it; the model
 * only gets the path. It's never kept in the chat, and the composer doesn't answer it, so it never shows as text.
 */
export function SecretCard({ chatId, part }: { chatId: string; part: ToolPart }) {
  const { label, reason } = secretRequestOf(part.toolName, part.input)!
  const [sent, send] = useAnswer(chatId, part.toolCallId)
  const [value, setValue] = useState('')
  const fieldRef = useRef<HTMLInputElement>(null)
  useEffect(() => fieldRef.current?.focus({ preventScroll: true }), [])
  const skip = (): void => send({ deny: true, reason: 'The user skipped it.' })
  return (
    <form
      role="group"
      aria-label={`It asks for ${label}`}
      className={CARD}
      onSubmit={(e) => {
        e.preventDefault()
        if (value) send({ answers: { [SECRET_ANSWER]: [value] } })
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        skip()
      }}
    >
      <div className="flex items-center gap-1.5 px-2.5 py-1.5">
        <KeyRoundIcon className="size-3.5 text-amber-600 dark:text-amber-400" />
        <span>
          It asks for <span className="font-medium">{label}</span>
          {reason && <span className="text-muted-foreground"> {reason}</span>}
        </span>
      </div>
      <div className="space-y-1.5 border-t px-2.5 py-2">
        <Input
          ref={fieldRef}
          type="password"
          autoComplete="off"
          spellCheck={false}
          disabled={sent}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={label}
          aria-label={label}
          className="h-control-sm text-xs"
        />
        <p className="text-muted-foreground">
          The model never sees it. A command that needs it asks you first, and only that command can read it. It’s
          forgotten when this reply ends.
        </p>
      </div>
      <div className="flex items-center gap-1.5 border-t px-2.5 py-2">
        <Button type="submit" size="sm" disabled={sent || !value}>
          Give it
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={sent} onClick={skip}>
          Skip
        </Button>
      </div>
    </form>
  )
}

/**
 * Claude Code's plan, once it's ready to work (ExitPlanMode): the plan itself, and Go ahead, or Keep
 * planning with what to change, which it's told.
 */
export function PlanCard({ chatId, part }: { chatId: string; part: ToolPart }) {
  const plan = (part.input as { plan?: unknown } | null)?.plan
  const [sent, send] = useAnswer(chatId, part.toolCallId)
  const [changing, setChanging] = useState(false)
  const [change, setChange] = useState('')
  const goRef = useRef<HTMLButtonElement>(null)
  useEffect(() => goRef.current?.focus({ preventScroll: true }), [])
  return (
    <div role="group" aria-label="Its plan, waiting for your go-ahead" className={CARD}>
      <div className="flex items-center gap-1.5 px-2.5 py-1.5">
        <ListChecksIcon className="size-3.5 text-amber-600 dark:text-amber-400" />
        <span>Its plan. Nothing has changed yet.</span>
      </div>
      <div className="selectable max-h-96 overflow-auto border-t px-3 py-2 text-sm">
        {typeof plan === 'string' && plan.trim() ? (
          <Markdown text={plan} streaming={false} messageId={part.toolCallId} />
        ) : (
          <span className="text-muted-foreground">It didn’t write one out.</span>
        )}
      </div>
      {changing ? (
        <form
          className="flex gap-1.5 border-t px-2.5 py-2"
          onSubmit={(e) => {
            e.preventDefault()
            send({ deny: true, reason: change.trim() || 'Keep planning.' })
          }}
        >
          <Input
            autoFocus
            value={change}
            onChange={(e) => setChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                setChanging(false)
              }
            }}
            placeholder="What to change? It plans again."
            aria-label="What to change in the plan"
            className="h-control-sm text-xs"
          />
          <Button type="submit" size="sm" variant="outline" disabled={sent}>
            Keep planning
          </Button>
        </form>
      ) : (
        <div className="flex items-center gap-1.5 border-t px-2.5 py-2">
          <Button size="sm" ref={goRef} disabled={sent} onClick={() => send({ allow: 'once' })}>
            Go ahead
          </Button>
          <Button size="sm" variant="outline" disabled={sent} onClick={() => setChanging(true)}>
            Keep planning…
          </Button>
        </div>
      )}
    </div>
  )
}

/**
 * The agent's to-do list as it keeps it (its TodoWrite, Codex's plan): done, underway, and still to
 * do. Underway shows a spinner while the reply runs; after, where it got to.
 */
export function Checklist({ items, live }: { items: ChecklistItem[]; live: boolean }) {
  const done = items.filter((item) => item.status === 'done').length
  return (
    <div className="rounded-lg border text-xs" role="group" aria-label="Its to-do list">
      <div className="flex items-center gap-1.5 px-2.5 py-1.5 text-muted-foreground">
        <ListChecksIcon className="size-3.5" />
        <span>To do</span>
        <span className="ml-auto tabular-nums">
          {done} of {items.length} done
        </span>
      </div>
      <ul className="space-y-1 border-t px-2.5 py-2">
        {items.map((item, i) => (
          <li key={i} className="flex items-start gap-2">
            <span className="mt-px flex size-3.5 shrink-0 items-center justify-center" aria-hidden>
              {item.status === 'done' ? (
                <CheckIcon className="size-3.5 text-muted-foreground" />
              ) : item.status === 'active' && live ? (
                <Spinner className="size-3" />
              ) : (
                <CircleIcon className={cn('size-2.5', item.status === 'active' && 'fill-current')} />
              )}
            </span>
            <span
              className={cn(
                item.status === 'done' && 'text-muted-foreground line-through',
                item.status === 'active' && 'font-medium',
              )}
            >
              <span className="sr-only">
                {item.status === 'done' ? 'Done: ' : item.status === 'active' ? 'Underway: ' : 'To do: '}
              </span>
              {item.text}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
