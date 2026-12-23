import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CheckIcon, ChevronRightIcon } from 'lucide-react'
import { shortcutClash } from '@shared/shortcuts'
import type { CliProviderInfo, KeyProviderInfo, LocalProviderInfo, ProviderId, ProviderInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Loading } from '@/components/ui/spinner'
import { api } from '@/lib/api'
import { chooseBackup } from '@/lib/data'
import { formatShortcut } from '@/lib/format'
import { hasAnyProvider, useStore, WELCOME_STEPS, type WelcomeStep } from '@/lib/store'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { AddKeyForm } from './AddKeyForm'
import { ConnectCliProvider } from './ConnectCliProvider'
import { ConnectLocalProvider } from './LocalProvider'
import { Mascot } from './Mascot'
import { ProviderLogo } from './ProviderLogo'
import { ShortcutRecorder } from './ShortcutRecorder'

/** What each harness the welcome can recommend is for you: your plan rather than a key. */
const PLANS: Partial<Record<ProviderId, string>> = { 'claude-code': 'Claude', codex: 'ChatGPT' }

/**
 * The first run (12.16), in three short steps: connect a model, try the hotkey, allow paste back,
 * then "You're set". It opens on a first run with nothing connected, and from Show welcome in ⌘K.
 * Every step after the first can be skipped; the first can't, as nothing works without a model.
 */
export function Welcome() {
  const welcome = useStore((s) => s.welcome)
  const step = welcome ?? 'connect'
  const [done, setDone] = useState(false)
  const expanded = useStore((s) => s.expanded)
  const setWelcome = useStore((s) => s.setWelcome)
  const focusComposer = useStore((s) => s.focusComposer)
  const finish = (): void => {
    setWelcome(null)
    // After the chat has drawn its composer.
    requestAnimationFrame(focusComposer)
  }
  const next = (): void => {
    const i = WELCOME_STEPS.indexOf(step)
    if (i === WELCOME_STEPS.length - 1) setDone(true)
    else setWelcome(WELCOME_STEPS[i + 1]!)
  }
  const back = (): void => setWelcome(WELCOME_STEPS[WELCOME_STEPS.indexOf(step) - 1] ?? 'connect')

  return (
    // Margins rather than centring the scroller's content, which cuts off its top once it's taller.
    // A fixed distance from the top, not centred, so the mascot and title stay put from step to
    // step (Review 4).
    <div className="flex min-h-0 flex-1 overflow-y-auto">
      <div
        className={cn(
          'mx-auto mt-[min(8vh,3rem)] mb-auto flex w-full max-w-sm flex-col px-6 py-8',
          expanded && 'max-w-md rounded-2xl border bg-card px-8 shadow-sm',
        )}
      >
        {done ? (
          <AllSet onStart={finish} />
        ) : step === 'connect' ? (
          // Shown only because nothing's connected (every key removed), not on a first run: connecting
          // goes back to the chat rather than on to the hotkey and paste steps (Review 4).
          <ConnectStep onNext={welcome ? next : () => {}} />
        ) : step === 'hotkey' ? (
          <HotkeyStep onBack={back} onNext={next} />
        ) : (
          <PasteStep onBack={back} onNext={next} />
        )}
      </div>
    </div>
  )
}

/** The mascot, a heading and a line, then where you are in the steps. */
function StepHeader({ title, lead, step }: { title: string; lead: ReactNode; step?: WelcomeStep }) {
  return (
    <header className="mb-6 flex flex-col items-center text-center">
      {/* It pops up to say hello as you arrive, and on each step (12.16). */}
      <Mascot
        key={step ?? 'done'}
        className="mb-4 w-16 animate-in duration-[180ms] ease-out fade-in-0 zoom-in-75 spin-in-12"
      />
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-1.5 text-muted-foreground">{lead}</p>
      {step && (
        <ol className="mt-4 flex gap-1.5" aria-label={`Step ${WELCOME_STEPS.indexOf(step) + 1} of 3`}>
          {WELCOME_STEPS.map((s) => (
            <li
              key={s}
              className={cn(
                'h-1.5 rounded-full transition-[width,background-color] duration-150',
                s === step ? 'w-5 bg-foreground' : 'w-1.5 bg-switch-off',
              )}
            />
          ))}
        </ol>
      )}
    </header>
  )
}

/** A step's content slides in from the side it comes from; with Reduce Motion it only fades. */
function StepBody({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 animate-in duration-150 ease-out fade-in-0 slide-in-from-right-2">
      {children}
    </div>
  )
}

/** Back and Skip on the left, the way on at the right. */
function StepFooter({ onBack, onSkip, next }: { onBack?: () => void; onSkip?: () => void; next: ReactNode }) {
  return (
    <footer className="mt-8 flex items-center gap-1">
      {onBack && (
        <Button variant="ghost" size="md" onClick={onBack}>
          Back
        </Button>
      )}
      {onSkip && (
        <Button variant="ghost" size="md" className="text-muted-foreground" onClick={onSkip}>
          Skip
        </Button>
      )}
      <div className="ml-auto">{next}</div>
    </footer>
  )
}

/** "✓ That's it" once a step is done, or what it waits for. Read out as it changes. */
function Status({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <p
      role="status"
      className={cn(
        'flex items-center justify-center gap-1.5 text-center text-xs',
        ok ? 'text-success' : 'text-muted-foreground',
      )}
    >
      {ok && <CheckIcon className="size-3.5 shrink-0" />}
      {children}
    </p>
  )
}

/**
 * Step 1: connect a model. What's on this Mac and signed in (Claude Code, Codex) comes first, as
 * it needs no key; otherwise an API key does. Every other way is folded under Other ways.
 */
function ConnectStep({ onNext }: { onNext: () => void }) {
  const providers = useStore((s) => s.providers)
  const connected = hasAnyProvider(providers)
  const [detected, setDetected] = useState<ProviderId[] | null>(null)
  useEffect(() => {
    void api.providers
      .detect()
      .then(setDetected)
      .catch(() => setDetected([]))
  }, [])
  // Connecting moves on by itself, but not when you came back here with one already.
  const before = useRef(providers.filter((p) => p.connected).length)
  const count = providers.filter((p) => p.connected).length
  useEffect(() => {
    if (count > before.current) onNext()
  }, [count, onNext])

  const keyProviders = providers.filter((p): p is KeyProviderInfo => p.auth === 'api-key')
  const recommended = (detected ?? [])
    .map((id) => providers.find((p): p is CliProviderInfo => p.id === id && p.auth === 'cli'))
    .filter((p) => p !== undefined)
  const others = providers.filter(
    (p) => !p.connected && p.auth !== 'api-key' && !recommended.includes(p as CliProviderInfo),
  )

  return (
    <>
      <StepHeader
        step="connect"
        title="Welcome to pockagent"
        lead="Ask a model from anywhere on your Mac. First, connect one: you can add more later."
      />
      <StepBody>
        {detected === null ? (
          <Loading label="Looking for Claude Code and Codex on this Mac…" />
        ) : recommended.length > 0 ? (
          recommended.map((p) => (
            <Way key={p.id} logo={p} title={`Use your ${PLANS[p.id] ?? p.name} plan`} recommended>
              <ConnectCliProvider
                provider={p}
                primary
                about={`${p.name} is on this Mac and signed in, so there's no key to add: chats go through your plan.`}
              />
            </Way>
          ))
        ) : (
          <Way title="Add an API key" recommended>
            <AddKeyForm providers={keyProviders} />
          </Way>
        )}
        <OtherWays keyProviders={recommended.length > 0 ? keyProviders : []} others={others} />
      </StepBody>
      <footer className={cn('mt-6 flex items-center gap-2', connected ? 'justify-between' : 'justify-center')}>
        {/* A new Mac (11.7): your chats come back from a backup; keys are entered again here. */}
        <Button variant="link" size="md" className="px-0 text-xs text-muted-foreground" onClick={chooseBackup}>
          Restore chats from a backup…
        </Button>
        {connected && (
          <Button size="md" onClick={onNext}>
            Continue
          </Button>
        )}
      </footer>
    </>
  )
}

/** One way in, as a card: the recommended one is lifted. */
function Way({
  logo,
  title,
  recommended = false,
  children,
}: {
  logo?: ProviderInfo
  title: string
  recommended?: boolean
  children: ReactNode
}) {
  return (
    <section
      className={cn('flex flex-col gap-3 rounded-xl border p-4', recommended && 'bg-background shadow-sm')}
      aria-label={title}
    >
      <h2 className="flex items-center gap-2 font-medium">
        {logo && <ProviderLogo logo={logo.logo} className="size-4" />}
        {title}
        {recommended && <span className="ml-auto text-2xs font-normal text-muted-foreground">Recommended</span>}
      </h2>
      {children}
    </section>
  )
}

/**
 * Every other way in, folded: an API key (when a plan came first), Claude Code or Codex when not
 * signed in, Apple Intelligence, Mock in a dev build, and the apps that run models on this Mac.
 * Each opens its own form when you pick it, so Ollama's address shows only once you want it.
 */
function OtherWays({ keyProviders, others }: { keyProviders: KeyProviderInfo[]; others: ProviderInfo[] }) {
  const [open, setOpen] = useState<string | null>(null)
  const rows: { id: string; name: string; logo?: ProviderInfo; about: string; form: ReactNode }[] = [
    ...(keyProviders.length > 0
      ? [
          {
            id: 'key',
            name: 'An API key',
            about: 'Anthropic, OpenAI, Gemini, SpaceXSI or OpenRouter: you pay the provider for what you use.',
            form: <AddKeyForm providers={keyProviders} />,
          },
        ]
      : []),
    ...others.map((p) => ({
      id: p.id,
      name: p.name,
      logo: p,
      about: p.auth === 'cli' || p.auth === 'local' ? p.about : '',
      form:
        p.auth === 'cli' ? (
          <ConnectCliProvider provider={p} about="" />
        ) : p.auth === 'local' ? (
          <ConnectLocalProvider provider={p as LocalProviderInfo} about="" />
        ) : null,
    })),
  ]
  if (rows.length === 0) return null
  return (
    <details className="group/other">
      <summary className="flex cursor-pointer items-center justify-center gap-1 py-1 text-xs text-muted-foreground select-none hover:text-foreground">
        Other ways
        <ChevronRightIcon className="size-3.5 transition-transform group-open/other:rotate-90" />
      </summary>
      <ul className="mt-2 flex flex-col divide-y rounded-xl border">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-col gap-3 px-4 py-3">
            <button
              type="button"
              aria-expanded={open === row.id}
              onClick={() => setOpen(open === row.id ? null : row.id)}
              className="flex items-start gap-2.5 text-left"
            >
              <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
                {row.logo && <ProviderLogo logo={row.logo.logo} className="size-4" />}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">{row.name}</span>
                {row.about && <span className="text-xs text-muted-foreground">{row.about}</span>}
              </span>
              <ChevronRightIcon
                className={cn(
                  'mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform',
                  open === row.id && 'rotate-90',
                )}
              />
            </button>
            {open === row.id && <div className="pl-6.5">{row.form}</div>}
          </li>
        ))}
      </ul>
    </details>
  )
}

/** Step 2: press the hotkey. It ticks when main hears it; the keys can change right here. */
function HotkeyStep({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const settings = useStore((s) => s.settings)
  const presses = useStore((s) => s.hotkeyPresses)
  // Presses before this step don't count.
  const [at] = useState(presses)
  const tried = presses > at
  const keys = settings?.shortcuts['toggle-window'] ?? ''
  const change = (next: string): void => {
    if (!settings) return
    const taken = shortcutClash(next, 'toggle-window', settings)
    if (taken) toast.error(`${formatShortcut(next)} is already the shortcut for ${taken}.`)
    else void api.settings.update({ shortcuts: { ...settings.shortcuts, 'toggle-window': next } })
  }
  return (
    <>
      <StepHeader
        step="hotkey"
        title="Open it from anywhere"
        lead="Press the keys below: pockagent hides. Press them again and it comes back, next to your cursor, in any app."
      />
      <StepBody>
        <div className="flex flex-col items-center gap-3">
          {keys ? (
            <kbd className="rounded-lg border bg-background px-4 py-2 font-sans text-2xl font-medium tracking-widest shadow-sm">
              {formatShortcut(keys)}
            </kbd>
          ) : (
            <p className="text-muted-foreground">No keys set yet: pick some.</p>
          )}
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            Change them:
            <ShortcutRecorder value={keys} onChange={change} />
          </div>
        </div>
        <Status ok={tried}>{tried ? 'That’s it. It works from any app.' : 'Waiting for you to press them…'}</Status>
      </StepBody>
      <StepFooter
        onBack={onBack}
        onSkip={tried ? undefined : onNext}
        next={
          <Button size="md" variant={tried ? 'default' : 'outline'} onClick={onNext}>
            Continue
          </Button>
        }
      />
    </>
  )
}

/**
 * Step 3: allow paste back. ⌘↩ presses ⌘V in the app you came from, which macOS lets an app do
 * only once you allow it (Accessibility). It ticks by itself once you have: main is asked every
 * second while this step shows.
 */
function PasteStep({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const [allowed, setAllowed] = useState<boolean | null>(null)
  useEffect(() => {
    let stopped = false
    const check = (): void =>
      void api.window.canPaste().then((can) => {
        if (!stopped) setAllowed(can)
      })
    check()
    const timer = setInterval(check, 1000)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [])
  return (
    <>
      <StepHeader
        step="paste"
        title="Paste answers where you work"
        lead={
          <>
            <Keys>⌘↩</Keys> pastes a reply straight into the app you came from. macOS asks you to allow it, once.
          </>
        }
      />
      <StepBody>
        {allowed === false && (
          <div className="flex flex-col items-center gap-2 text-center">
            <Button size="md" onClick={() => void api.window.allowPaste()}>
              Allow…
            </Button>
            <p className="text-xs text-muted-foreground">
              In System Settings › Privacy & Security › Accessibility, turn on pockagent.
            </p>
          </div>
        )}
        {allowed !== null && (
          <Status ok={allowed}>
            {allowed ? 'Allowed. ⌘↩ pastes a reply into the app you were in.' : 'Not allowed yet.'}
          </Status>
        )}
      </StepBody>
      <StepFooter
        onBack={onBack}
        onSkip={allowed ? undefined : onNext}
        next={
          <Button size="md" variant={allowed ? 'default' : 'outline'} onClick={onNext}>
            Continue
          </Button>
        }
      />
    </>
  )
}

/** The end: the keys worth knowing, where the rest is, and into the chat. */
function AllSet({ onStart }: { onStart: () => void }) {
  const settings = useStore((s) => s.settings)
  // Your own keys, and only the ones you have: a shortcut you cleared isn't one to remember.
  const tips = [
    [settings?.shortcuts['quick-answer'], 'A quick question, answered in a small box.'],
    [settings?.shortcuts['act-on-selection'], 'Do something with the text you selected.'],
    [settings?.windowShortcuts['open-palette'], 'Everything else, in the window: chats, models, settings.'],
  ].filter((tip): tip is [string, string] => !!tip[0])
  return (
    <>
      <StepHeader
        title="You’re set"
        lead={tips.length > 0 ? 'Keys to remember, from any app or in the window:' : 'Ask away.'}
      />
      <StepBody>
        <ul className="flex flex-col gap-2.5">
          {tips.map(([keys, what]) => (
            <Tip key={what} keys={formatShortcut(keys)}>
              {what}
            </Tip>
          ))}
        </ul>
        {/* Selected text and screenshots have no keys unless you set them (Liam), so say where they are. */}
        <p className="mt-4 text-muted-foreground">
          Right-click the menu bar icon to act on selected text, ask about a screenshot or open a recent chat.
        </p>
      </StepBody>
      <footer className="mt-8 flex justify-end">
        <Button size="md" autoFocus onClick={onStart}>
          Start chatting
        </Button>
      </footer>
    </>
  )
}

function Tip({ keys, children }: { keys: string; children: ReactNode }) {
  return (
    <li className="flex items-center gap-3">
      <Keys className="w-14 shrink-0 text-center">{keys}</Keys>
      <span>{children}</span>
    </li>
  )
}

function Keys({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd className={cn('rounded-sm border bg-muted px-1.5 py-0.5 font-sans text-xs text-foreground', className)}>
      {children}
    </kbd>
  )
}
