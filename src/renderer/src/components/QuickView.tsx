import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  BookTextIcon,
  ChevronDownIcon,
  EyeOffIcon,
  InfoIcon,
  TriangleAlertIcon,
  WandSparklesIcon,
  XIcon,
} from 'lucide-react'
import { toast, useSonner, type ToastT } from 'sonner'
import { useShallow } from 'zustand/react/shallow'
import { seesImages } from '@shared/capabilities'
import { quickModelFor } from '@shared/command-context'
import { fuzzySort } from '@shared/fuzzy'
import { messageText } from '@shared/message-parts'
import { SELECTION_ACTIONS, selectionPreview, type SelectionChoice } from '@shared/selection-actions'
import type { Message, ModelRef, ReasoningPart } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { api, reportErrors } from '@/lib/api'
import { startInBackground } from '@/lib/ask'
import { replaceSelection, runCommand } from '@/lib/commands'
import { modelName, sameModel } from '@/lib/format'
import { secretsIn, sendSignature, useSecretsStop } from '@/lib/secrets'
import { showsQuickAnswer, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { useWindowMotion } from '@/lib/window-motion'
import { EmptyState, quoted } from './EmptyState'
import { ErrorBox } from './ErrorBox'
import { Mascot } from './Mascot'
import { MicButton } from './MicButton'
import { MessageParts } from './MessageParts'
import { ModelRow } from './ModelPicker'
import { ProviderLogo, useProviderLogo } from './ProviderLogo'
import { SecretsBar } from './SecretsBar'
import { Waiting } from './Waiting'

/** How long a finished answer stays before the window fades out, unless you hover it or press a key. */
const FADE_AFTER = 5000
/** How long a notice stays in the view, unless the toast asked for longer. */
const NOTICE_TIME = 6000

/** Grows the window back to its usual size, showing the answer's chat. */
const openAsChat = (): void => api.window.leaveQuick()

/**
 * The compact answer view: the window shrunk to a Spotlight-sized box for a quick answer (⌃⌥Q),
 * a question about a screenshot (⌃⌥S) or acting on selected text (⌃⌥A). It asks, or lists what to
 * do with the selection, then shows the answer as it streams. A finished quick answer fades after a few seconds; ↩ opens it as a
 * full chat instead. Each is an ordinary chat in your history.
 */
export function QuickView() {
  const quickChat = useStore((s) => s.quickChat)
  const selection = useStore((s) => s.selection)
  const quickShot = useStore((s) => s.quickShot)
  if (quickChat) return <QuickAnswer key={quickChat.asked} />
  if (selection && !selection.chatId) return <SelectionPicker text={selection.text} />
  if (quickShot) return <QuickAsk key={quickShot.shot.key} shot={quickShot.shot.url} />
  return <QuickAsk />
}

/**
 * The view's frame. It tells main how tall it wants the window, from what it shows; past the
 * window's limit, the middle (`body`) scrolls. Toasts show as lines under the top part
 * (QuickNotices). It grows in as the window opens, as the usual window does (12.12), and fades out
 * before the window grows into the usual one (↩, ⌘O).
 */
function QuickShell({
  top,
  body,
  bottom,
  onHover,
}: {
  top: ReactNode
  body?: ReactNode
  bottom?: ReactNode
  onHover?: (hovered: boolean) => void
}) {
  const motion = useWindowMotion()
  const resizing = useStore((s) => s.resizing)
  const root = useRef<HTMLDivElement>(null)
  const header = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [scrolled, setScrolled] = useState(false)

  useLayoutEffect(() => {
    const measure = (): void => {
      if (!root.current) return
      // Its full height, as if the window were tall enough: what overflows the top part, plus
      // the scroller as tall as what's in it rather than as tall as it's allowed to be.
      const scrolled =
        scroller.current && content.current ? content.current.offsetHeight - scroller.current.clientHeight : 0
      api.window.setQuickHeight(root.current.scrollHeight + scrolled)
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const el of [root.current, header.current, content.current]) if (el) observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Keep the newest text in view as the answer grows.
  useLayoutEffect(() => {
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  })

  return (
    <div
      ref={root}
      onMouseEnter={() => onHover?.(true)}
      onMouseLeave={() => onHover?.(false)}
      style={motion}
      className={cn(
        'flex max-h-screen flex-col overflow-hidden rounded-xl bg-background transition-opacity duration-[70ms] ease-out',
        resizing && 'opacity-0',
      )}
    >
      <div ref={header} className="shrink-0">
        {top}
        <QuickNotices />
      </div>
      {body && (
        <div
          ref={scroller}
          className="min-h-0 flex-1 overflow-y-auto border-t"
          onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}
        >
          {/* Scrolled, the answer fades under the bar rather than meeting it at a cut (12.31). */}
          <div
            aria-hidden
            className={cn(
              'pointer-events-none sticky top-0 z-10 -mb-4 h-4 bg-linear-to-b from-background to-transparent transition-opacity',
              !scrolled && 'opacity-0',
            )}
          />
          <div ref={content} className="px-4 py-3">
            {body}
          </div>
        </div>
      )}
      {bottom}
    </div>
  )
}

/**
 * Toasts, as lines in the view rather than over it: a toast would cover the one-line box, and the
 * window only grows for what's inside the view. App leaves the usual toaster out meanwhile.
 */
function QuickNotices() {
  const { toasts } = useSonner()
  if (toasts.length === 0) return null
  return (
    <div className="border-t">
      {toasts.map((t) => (
        <QuickNotice key={t.id} notice={t} />
      ))}
    </div>
  )
}

/** One notice. It goes after a few seconds, as a toast would, or with ×. */
function QuickNotice({ notice }: { notice: ToastT }) {
  useEffect(() => {
    const timer = setTimeout(() => toast.dismiss(notice.id), notice.duration ?? NOTICE_TIME)
    return () => clearTimeout(timer)
  }, [notice.id, notice.duration])
  const error = notice.type === 'error'
  const Icon = error ? TriangleAlertIcon : InfoIcon
  return (
    <div
      className={cn('flex items-start gap-2 px-4 py-2 text-xs', error ? 'text-destructive' : 'text-muted-foreground')}
    >
      <Icon className="mt-px size-3.5 shrink-0" />
      <span className="selectable min-w-0 flex-1">
        {typeof notice.title === 'function' ? notice.title() : notice.title}
      </span>
      <button
        type="button"
        aria-label="Dismiss"
        title="Dismiss"
        className="shrink-0 hover:text-foreground"
        onClick={() => toast.dismiss(notice.id)}
      >
        <XIcon className="size-3.5" />
      </button>
    </div>
  )
}

/**
 * A one-line box for the question. ↩ asks it in a new chat. With ⌃⌥S's screenshot (`shot`, its
 * thumbnail), the question is about the shot, and ⌘O takes both to the usual window instead. What
 * you type is in the store, so it's still there if the ask fails.
 */
function QuickAsk({ shot }: { shot?: string }) {
  const question = useStore((s) => s.quickQuestion)
  const setQuestion = useStore((s) => s.setQuickQuestion)
  const dictationApp = useStore((s) => s.settings?.dictationApp ?? false)
  /** The question when you started speaking (12.25). */
  const spokenFrom = useRef<string | null>(null)
  const askQuick = useStore((s) => s.askQuick)
  const openQuickShot = useStore((s) => s.openQuickShot)
  const checkSecrets = useStore((s) => s.settings?.checkSecrets ?? true)
  const secrets = useSecretsStop()
  const secretsShown = secrets.shownFor(sendSignature(question.trim()))
  /** Whether the question came from speaking (10.4), so its answer is read aloud. */
  const spoken = useRef(false)
  /** As the composer does: the first ↩ says what secrets it found, the next masks them. */
  const ask = (anyway = false): void => {
    const found = checkSecrets && !anyway ? secretsIn(question.trim()) : []
    if (secrets.stops(sendSignature(question.trim()), found)) return
    secrets.dismiss()
    // Spoken, the answer is read aloud once it's done (10.4).
    if (spoken.current) useStore.getState().expectSpokenReply(null)
    spoken.current = false
    reportErrors(askQuick(question, found.length > 0))
  }
  return (
    <QuickShell
      top={
        <>
          <div className="flex h-14 shrink-0 items-center gap-3 px-4">
            {shot ? (
              <img src={shot} alt="Your screenshot" className="size-9 shrink-0 rounded-sm border object-cover" />
            ) : (
              <Mascot className="w-6 shrink-0" />
            )}
            <input
              autoFocus
              aria-label="Quick question"
              placeholder={shot ? 'Ask about your screenshot…' : 'Ask a quick question…'}
              value={question}
              onChange={(e) => {
                setQuestion(e.target.value)
                // About to ask: a connection to the provider, if it's gone (12.15).
                useStore.getState().warmUp(true)
              }}
              onKeyDown={(e) => {
                if (shot && e.code === 'KeyO' && e.metaKey && !e.shiftKey) {
                  e.preventDefault()
                  reportErrors(openQuickShot(question))
                  return
                }
                if (e.key !== 'Enter' || e.shiftKey || !question.trim()) return
                e.preventDefault()
                // ⌥↩: a background task (9.14) instead of a quick answer; the view closes. Not with
                // ⌃⌥S's screenshot, which only a quick answer takes: ⌥↩ asks as ↩ does.
                if (e.altKey && !shot) {
                  reportErrors(startInBackground(question).then(() => runCommand('hide-window')))
                  return
                }
                ask()
              }}
              className="min-w-0 flex-1 bg-transparent text-lg outline-none placeholder:text-muted-foreground"
            />
            {!dictationApp && (
              <MicButton
                chatId={null}
                // Words as you speak (12.25), after what was typed when you started.
                onHeard={(heard) => {
                  const before = (spokenFrom.current ??= useStore.getState().quickQuestion)
                  if (!heard) {
                    spokenFrom.current = null
                    return setQuestion(before)
                  }
                  const words = [heard.said.trim(), heard.tentative.trim()].filter(Boolean).join(' ')
                  setQuestion(before.trim() ? `${before.trimEnd()} ${words}` : words)
                }}
                onText={(said) => {
                  spoken.current = true
                  const typed = spokenFrom.current ?? useStore.getState().quickQuestion
                  spokenFrom.current = null
                  setQuestion(typed.trim() ? `${typed.trimEnd()} ${said}` : said)
                  document.querySelector<HTMLElement>('[aria-label="Quick question"]')?.focus()
                }}
              />
            )}
            <QuickModel />
          </div>
          {shot && <UnseenNote />}
          {secretsShown && (
            <SecretsBar
              found={secretsShown}
              onMask={() => ask()}
              onSendAnyway={() => ask(true)}
              onEdit={() => {
                secrets.dismiss()
                document.querySelector<HTMLElement>('[aria-label="Quick question"]')?.focus()
              }}
              className="mx-4 mb-2"
            />
          )}
        </>
      }
      bottom={
        shot && (
          <div className="flex h-8 shrink-0 items-center gap-3 border-t px-4 text-2xs text-muted-foreground">
            <span>
              <kbd className="font-sans">↩</kbd> Ask
            </span>
            <button
              type="button"
              className="hover:text-foreground"
              aria-label="Open in the window (⌘O)"
              onClick={() => reportErrors(openQuickShot(question))}
            >
              <kbd className="font-sans">⌘O</kbd> Open in the window
            </button>
          </div>
        )
      }
    />
  )
}

/**
 * The model the quick answer goes to: Settings' quick-answer model, or the one you pick here for
 * this question alone. A saved prompt's own model still wins over it.
 */
function QuickModel({
  followUp,
}: {
  /** Under an answer (12.31): the model for a follow-up, which answered, and what picking does. */
  followUp?: { model: ModelRef; answeredBy?: ModelRef; onPick: (model: ModelRef) => void }
}) {
  const providers = useStore((s) => s.providers).filter((p) => p.connected)
  const setQuickModel = useStore((s) => s.setQuickModel)
  const shot = useStore((s) => !!s.quickShot)
  const asking = useStore((s) => quickModelFor(s, s.quickModel, shot).model ?? s.defaultModel)
  const model = followUp?.model ?? asking
  const models = useStore((s) => s.models)
  const logo = useProviderLogo(model?.providerId)
  if (!model) return null
  const label = !followUp
    ? 'Model for this question'
    : followUp.answeredBy && sameModel(followUp.answeredBy, model)
      ? `Answered by ${modelName(models, model)}. Pick another for a follow-up`
      : 'Model for a follow-up'
  const pick = (picked: ModelRef): void => (followUp ? followUp.onPick(picked) : setQuickModel(picked))
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={label}
          title={label}
          className="flex max-w-40 shrink-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted active:bg-pressed hover:text-foreground"
        >
          <ProviderLogo logo={logo} />
          <span className="truncate">{modelName(models, model)}</span>
          <ChevronDownIcon className="size-3 shrink-0" />
        </button>
      </DropdownMenuTrigger>
      {/* Back to the question box once you've picked, so ↩ asks. */}
      <DropdownMenuContent align="end" className="max-h-[50vh] w-72 overflow-y-auto" onCloseAutoFocus={focusQuickInput}>
        {providers.map((p) => (
          <div key={p.id}>
            <DropdownMenuLabel className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ProviderLogo logo={p.logo} className="size-3" />
              {p.name}
            </DropdownMenuLabel>
            {p.models.map((m) => (
              <DropdownMenuItem key={m.modelId} onSelect={() => pick({ providerId: m.providerId, modelId: m.modelId })}>
                <ModelRow
                  model={m}
                  selected={sameModel(m, model)}
                  note={shot && !seesImages(m) ? 'Can’t see images: it’d only be told there’s a screenshot' : null}
                />
              </DropdownMenuItem>
            ))}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * Says when ⌃⌥S's screenshot goes to another model than Settings' quick-answer one, because that
 * one can't see images (quickModelFor), or when the model picked here can't see it.
 */
function UnseenNote() {
  const models = useStore((s) => s.models)
  const { model, insteadOf } = useStore(useShallow((s) => quickModelFor(s, s.quickModel, true)))
  const blind = !insteadOf && model && !seesImages(models.find((m) => sameModel(m, model)))
  if (!insteadOf && !blind) return null
  return (
    <div className="flex items-center gap-1.5 px-4 pb-2 text-xs text-amber-700 dark:text-amber-400">
      <EyeOffIcon className="size-3.5 shrink-0" />
      {insteadOf
        ? `${modelName(models, insteadOf)} can’t see images, so ${modelName(models, model)} answers this.`
        : `${modelName(models, model)} can’t see images: it’ll only be told there’s a screenshot.`}
    </div>
  )
}

/** Puts the cursor back in the answer view's text box after a menu closes. */
function focusQuickInput(event: Event): void {
  const input = document.querySelector<HTMLElement>(
    '[aria-label="Quick question"], [aria-label="Follow-up question"], [cmdk-input]',
  )
  if (!input) return
  event.preventDefault()
  input.focus()
}

/** What to do with the selected text: the built-in actions, then your saved prompts. */
function SelectionPicker({ text }: { text: string }) {
  const [query, setQuery] = useState('')
  const checkSecrets = useStore((s) => s.settings?.checkSecrets ?? true)
  // Found as the picker opens, so you see it before picking: what you pick sends it masked.
  const found = useMemo(() => (checkSecrets ? secretsIn(text, [], 'your selection') : []), [checkSecrets, text])
  const [anyway, setAnyway] = useState(false)
  const act = useStore((s) => s.actOnSelection)
  const actOnSelection = (choice: SelectionChoice): Promise<void> => act(choice, found.length > 0 && !anyway)
  const prompts = useStore((s) => s.prompts)
  const translateTo = useStore((s) => s.settings?.translateTo ?? 'English')
  const actions = fuzzySort(SELECTION_ACTIONS, query, (a) => a.title({ translateTo }))
  const shownPrompts = fuzzySort(prompts, query, (p) => p.name)
  return (
    <QuickShell
      top={
        <Command shouldFilter={false} className="bg-transparent">
          <CommandInput autoFocus value={query} onValueChange={setQuery} placeholder="What should I do with it?" />
          <div className="flex items-center gap-2 px-3 pt-2 pb-1 text-xs text-muted-foreground">
            <span className="min-w-0 flex-1 truncate" title={text}>
              “{selectionPreview(text)}”
            </span>
            <QuickModel />
          </div>
          {found.length > 0 && (
            <SecretsBar
              found={found}
              sendingAnyway={anyway}
              onSendAnyway={() => setAnyway(!anyway)}
              className="mx-3 my-1"
            />
          )}
          <CommandList>
            <CommandEmpty className="py-0">
              <EmptyState
                title={`Nothing matches ${quoted(query)}`}
                action={
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setQuery('')
                      document.querySelector<HTMLElement>('[cmdk-input]')?.focus()
                    }}
                  >
                    Clear search
                  </Button>
                }
              />
            </CommandEmpty>
            {actions.length > 0 && (
              <CommandGroup heading="Actions">
                {actions.map((a) => (
                  <CommandItem
                    key={a.id}
                    value={`act:${a.id}`}
                    onSelect={() => reportErrors(actOnSelection({ kind: 'action', action: a.id }))}
                  >
                    <WandSparklesIcon />
                    {a.title({ translateTo })}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {shownPrompts.length > 0 && (
              <CommandGroup heading="Saved prompts">
                {shownPrompts.map((p) => (
                  <CommandItem
                    key={p.id}
                    value={`prompt:${p.id}`}
                    onSelect={() => reportErrors(actOnSelection({ kind: 'prompt', promptId: p.id }))}
                  >
                    <BookTextIcon />
                    <span className="truncate">{p.name}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      }
    />
  )
}

/**
 * What you asked, then the answer as it streams. ↩ opens it as a chat, or replaces the selection
 * for an action that does; ⌘O always opens it, and ⌘C copies it when nothing's selected. Once it's
 * in, the bar is a field for a follow-up (12.31): start typing, and ↩ asks it in the same chat, its
 * answer under the last, as in a chat. A finished answer fades unless you hover it or press a key;
 * one that can still replace the selection stays, so it can't vanish as you go to paste it. Copy,
 * Paste and Stop wait until the answer's chat is open (`ready`), or they'd act on the chat behind
 * the view.
 */
function QuickAnswer() {
  const quickChat = useStore((s) => s.quickChat)!
  const selection = useStore((s) => s.selection)
  const messages = useStore((s) => (quickChat.chatId ? s.messages[quickChat.chatId] : undefined)) ?? NO_MESSAGES
  const reply = messages.findLast((m) => m.role === 'assistant')
  const ready = useStore(showsQuickAnswer)
  const [held, setHeld] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [followUp, setFollowUp] = useState('')
  const [followModel, setFollowModel] = useState<ModelRef | null>(null)
  /** The follow-up asked, and when, until its reply starts. */
  const [asked, setAsked] = useState<{ question: string; at: number } | null>(null)
  // Its reply has started: it's in the list from here.
  if (asked !== null && reply && reply.createdAt >= asked.at) setAsked(null)
  const done = reply?.status === 'complete' && asked === null
  const streaming = !reply || reply.status === 'streaming' || asked !== null
  const hasText = !!reply && messageText(reply) !== ''
  // Replace only works once (DECISIONS.md), so after it, ↩ opens the chat.
  const replaces = quickChat.replaces && selection?.chatId === quickChat.chatId

  const askFollowUp = (): void => {
    const question = followUp.trim()
    if (!question || !quickChat.chatId || streaming) return
    setAsked({ question, at: Date.now() })
    setFollowUp('')
    reportErrors(
      api.quick.followUp(quickChat.chatId, question, followModel ?? undefined).catch((error: Error) => {
        setAsked(null)
        setFollowUp(question)
        throw error
      }),
    )
  }

  useEffect(() => {
    if (!done || replaces || held || hovered) return
    // The window fades out as it hides, as it does on Esc (12.12).
    const timer = setTimeout(() => runCommand('hide-window'), FADE_AFTER)
    return () => clearTimeout(timer)
  }, [done, replaces, held, hovered])

  useEffect(() => {
    // The ↩ that asked, or picked the action, can still be on its way when this appears, or held
    // down, repeating.
    const since = performance.now()
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.repeat || e.timeStamp < since) return
      setHeld(true)
      const plain = !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey
      const typing = document.activeElement instanceof HTMLInputElement
      if (e.key === 'Enter' && plain) {
        // A follow-up typed goes; with none, ↩ does what it did before (12.31).
        if (followUp.trim()) askFollowUp()
        // A failed or stopped action opens too, where Retry is.
        else if (replaces && done) replaceSelection()
        else if (!replaces || !streaming) openAsChat()
      } else if (e.code === 'KeyO' && e.metaKey && !e.shiftKey) {
        openAsChat()
      } else if (
        ready &&
        e.code === 'KeyC' &&
        e.metaKey &&
        !e.shiftKey &&
        !window.getSelection()?.toString() &&
        // Words picked in the follow-up field copy as words.
        !(
          typing &&
          (document.activeElement as HTMLInputElement).selectionStart !==
            (document.activeElement as HTMLInputElement).selectionEnd
        )
      ) {
        runCommand('copy-last-reply')
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const copy: [string, string, () => void] = ['⌘C', 'Copy', () => runCommand('copy-last-reply')]
  const hints: [string, string, () => void][] = !ready
    ? []
    : streaming
      ? [['⌘.', 'Stop', () => runCommand('stop-reply')]]
      : followUp.trim()
        ? [
            ['↩', 'Ask', askFollowUp],
            ['⌘O', 'Open as chat', openAsChat],
          ]
        : replaces && done
          ? [['↩', 'Replace', replaceSelection], ['⌘O', 'Open as chat', openAsChat], copy]
          : hasText
            ? [['↩', 'Open as chat', openAsChat], copy, ['⌘↩', 'Paste', () => runCommand('paste-last-reply')]]
            : [['↩', 'Open as chat', openAsChat]]

  // What you asked, then its answer, for each turn (12.31). The first question is what you typed,
  // or the action you picked, not the message main wrote from it.
  const turns = quickTurns(messages, quickChat.asked)
  if (asked !== null) turns.push({ question: asked.question })
  if (turns.length === 0) turns.push({ question: quickChat.asked })
  const last = turns.length - 1

  return (
    <QuickShell
      onHover={setHovered}
      top={
        // The bar you asked in stays (12.12): the mascot, or the screenshot it's about. Once the
        // answer's in, it's where a follow-up goes, the model for it beside it (12.31).
        <div className="flex h-14 shrink-0 items-center gap-3 px-4">
          {quickChat.shot ? (
            // As ⌃⌥A's answer shows the selected text. Quick Look enlarges it.
            <button
              type="button"
              title="The screenshot you asked about. Click to see it in Quick Look"
              aria-label="Show the screenshot"
              className="shrink-0 cursor-zoom-in"
              onClick={() =>
                reportErrors(api.attachments.open({ ...quickChat.shot!.image, name: 'Screenshot' }, 'look'))
              }
            >
              <img src={quickChat.shot.url} alt="" className="size-9 rounded-sm border object-cover" />
            </button>
          ) : (
            <Mascot className="w-6 shrink-0" />
          )}
          <input
            autoFocus
            aria-label="Follow-up question"
            placeholder={streaming ? 'Answering…' : 'Ask a follow-up…'}
            value={followUp}
            onChange={(e) => {
              setFollowUp(e.target.value)
              // About to ask: a connection to the provider, if it's gone (12.15).
              useStore.getState().warmUp(true)
            }}
            className="min-w-0 flex-1 bg-transparent text-lg outline-none placeholder:text-muted-foreground"
          />
          {reply?.model && (
            <QuickModel
              followUp={{ model: followModel ?? reply.model, answeredBy: reply.model, onPick: setFollowModel }}
            />
          )}
        </div>
      }
      body={
        <div className="flex flex-col gap-3">
          {turns.map((turn, i) => (
            <div key={i} className="flex flex-col gap-1.5">
              {/* What you asked, small, so the answer is the biggest thing (12.31). */}
              <p className="line-clamp-2 text-xs text-muted-foreground">
                {turn.question}
                {i === 0 && selection && selection.chatId === quickChat.chatId && (
                  <span title={selection.text}> · “{selectionPreview(selection.text, 60)}”</span>
                )}
              </p>
              {i < last && turn.answer ? (
                <MessageParts
                  chatId={turn.answer.chatId}
                  messageId={turn.answer.id}
                  parts={turn.answer.parts}
                  streaming={false}
                  format={turn.answer.format}
                  pictures={turn.answer.attachments}
                />
              ) : i < last ? null : asked === null && reply?.status === 'error' && turn.answer === reply ? (
                <ErrorBox live>{reply.error}</ErrorBox>
              ) : asked === null && reply && hasText && turn.answer === reply ? (
                <MessageParts
                  chatId={reply.chatId}
                  messageId={reply.id}
                  parts={reply.parts}
                  streaming={streaming}
                  format={reply.format}
                  pictures={reply.attachments}
                />
              ) : (
                // The same line as a chat's while it waits for the first words, "Thinking…" too (12.13).
                <Waiting
                  model={asked === null ? reply?.model : (followModel ?? reply?.model)}
                  since={asked === null ? reply?.createdAt : asked.at}
                  thought={
                    asked === null
                      ? reply?.parts.findLast((p): p is ReasoningPart => p.type === 'reasoning')
                      : undefined
                  }
                />
              )}
            </div>
          ))}
        </div>
      }
      bottom={
        // What you can do with the answer, as buttons with their keys (12.11), not a line of small print.
        <div className="flex h-9 shrink-0 items-center gap-1 border-t px-2.5 text-xs text-muted-foreground">
          {hints.map(([keys, label, run]) => (
            <button
              key={label}
              type="button"
              className="flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-muted hover:text-foreground active:bg-pressed"
              // Its name first and its keys after, as the header's buttons say them (12.32).
              aria-label={`${label} (${keys})`}
              onClick={run}
            >
              <kbd className="rounded-sm border bg-muted px-1 font-sans text-2xs">{keys}</kbd> {label}
            </button>
          ))}
        </div>
      }
    />
  )
}

const NO_MESSAGES: Message[] = []

/**
 * A quick answer's chat as questions and answers (12.31): each of your messages, and the reply
 * after it. The first question is `first`, what you typed or the action you picked.
 */
function quickTurns(messages: Message[], first: string): { question: string; answer?: Message }[] {
  const turns: { question: string; answer?: Message }[] = []
  for (const message of messages) {
    if (message.role === 'user') turns.push({ question: turns.length === 0 ? first : messageText(message) })
    else if (message.role === 'assistant' && turns.length > 0) turns[turns.length - 1]!.answer = message
  }
  return turns
}
