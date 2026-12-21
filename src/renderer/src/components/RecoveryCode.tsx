import { useEffect, useState } from 'react'
import { TriangleAlertIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api, reportErrors } from '@/lib/api'
import { formatBytes } from '@/lib/attachments'
import { useStore } from '@/lib/store'

/** How fast a new code rewrites the chats: measured at about 9.5 seconds a GB on an M-series Mac. */
const REKEY_BYTES_A_SECOND = 100_000_000

/**
 * The recovery code (7.17), from Settings → Privacy or ⌘K: the key your chats are encrypted with,
 * to keep somewhere safe. It unlocks them on a new Mac, or here if the Keychain loses their key.
 * New code… (or ⌘K → New recovery code…) rekeys them, for a code that leaked (7.20).
 */
export function RecoveryCodeDialog() {
  const open = useStore((s) => s.recoveryCodeOpen)
  const setOpen = useStore((s) => s.setRecoveryCodeOpen)
  // Closing while the chats are being rekeyed would lose the only sight of the new code.
  const [making, setMaking] = useState(false)
  return (
    <Dialog open={!!open} onOpenChange={(o) => !o && !making && setOpen(false)}>
      <DialogContent className="gap-3 bg-popover p-4 sm:max-w-md" showCloseButton={!making}>
        {open && <Steps start={open} close={() => setOpen(false)} onMaking={setMaking} />}
      </DialogContent>
    </Dialog>
  )
}

type Step = 'show' | 'ask' | 'making' | 'made'

function Steps({
  start,
  close,
  onMaking,
}: {
  start: 'show' | 'new'
  close: () => void
  onMaking: (making: boolean) => void
}) {
  const [step, setStep] = useState<Step>(start === 'new' ? 'ask' : 'show')
  const [code, setCode] = useState<string | null>(null)
  useEffect(() => {
    if (start !== 'show') return
    let current = true
    api.privacy.recoveryCode().then(
      (c) => current && setCode(c),
      (error: Error) => toast.error(error.message),
    )
    return () => {
      current = false
    }
  }, [start])

  // A big database takes a while, and main can do nothing else meanwhile, so the question says so.
  const [size, setSize] = useState<number | null>(null)
  const asking = step === 'ask'
  useEffect(() => {
    if (!asking) return
    let current = true
    void api.privacy.chatsSize().then((s) => current && setSize(s))
    return () => {
      current = false
    }
  }, [asking])
  const seconds = size === null ? 0 : Math.round(size / REKEY_BYTES_A_SECOND)

  const make = (): void => {
    setStep('making')
    onMaking(true)
    api.privacy
      .newRecoveryCode()
      .then(
        (c) => {
          setCode(c)
          setStep('made')
        },
        (error: Error) => {
          toast.error(error.message)
          close()
        },
      )
      .finally(() => onMaking(false))
  }

  if (step === 'ask' || step === 'making') {
    return (
      <>
        <DialogHeader className="text-left">
          <DialogTitle className="text-base">Make a new recovery code?</DialogTitle>
          <DialogDescription>
            Your chats get a new key, and your current code stops opening them. A backup from before now (Time Machine,
            a copy of the data folder) still opens only with the current code, so keep that as long as you keep the
            backup.
            {seconds >= 3 &&
              ` Your chats take up ${formatBytes(size!)}, so this takes about ${seconds} seconds, and pockagent stops responding until it’s done.`}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-row justify-end">
          <Button
            variant="outline"
            autoFocus
            disabled={step === 'making'}
            onClick={() => (start === 'new' ? close() : setStep('show'))}
          >
            Cancel
          </Button>
          <Button disabled={step === 'making'} onClick={make}>
            {step === 'making' ? 'Making a new code…' : 'Make new code'}
          </Button>
        </DialogFooter>
      </>
    )
  }

  const groups = code?.split('-') ?? []
  return (
    <>
      <DialogHeader className="text-left">
        <DialogTitle className="text-base">{step === 'made' ? 'New recovery code' : 'Recovery code'}</DialogTitle>
        <DialogDescription>
          {step === 'made'
            ? 'Your chats are on a new key, and this is its code. Replace the old code in your password manager with it.'
            : 'Your chats are encrypted with a key only this Mac’s Keychain can read. This code is that key. Keep it in your password manager: on a new Mac, copy pockagent’s data folder across and enter it there.'}
        </DialogDescription>
      </DialogHeader>
      <div className="select-text rounded-md bg-muted px-3 py-2.5 text-center font-mono text-sm tracking-wide">
        {code ? (
          <>
            <div>{groups.slice(0, 7).join('-')}</div>
            <div>{groups.slice(7).join('-')}</div>
          </>
        ) : (
          <div className="text-muted-foreground">…</div>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Anyone with this code and a copy of your data folder can read your chats.
      </p>
      <DialogFooter className="flex-row justify-end">
        {step === 'show' && (
          <Button variant="ghost" className="mr-auto" onClick={() => setStep('ask')}>
            New code…
          </Button>
        )}
        <Button
          variant="outline"
          disabled={!code}
          onClick={() => reportErrors(api.privacy.copyRecoveryCode().then(() => toast('Copied the recovery code.')))}
        >
          Copy
        </Button>
        <Button onClick={close}>Done</Button>
      </DialogFooter>
    </>
  )
}

/** Settings → Privacy's row: says the code isn't saved until you've seen it once. */
export function useRecoveryCodeSaved(): boolean | null {
  const open = useStore((s) => s.recoveryCodeOpen)
  const [saved, setSaved] = useState<boolean | null>(null)
  useEffect(() => {
    if (open) return
    let current = true
    void api.privacy.recoveryCodeSaved().then((s) => current && setSaved(s))
    return () => {
      current = false
    }
  }, [open])
  return saved
}

/**
 * The card at the top of a new chat (App.tsx's EmptyChat) asking you to save the recovery code (pre-release review):
 * without it, a reset Keychain (a forgotten Mac password does that) or a new Mac loses every chat,
 * and backups open with the same key. Settings → Privacy's amber card is easy never to see, so
 * this asks once you have a few chats. Show code… counts as saved; Later asks again in a week.
 */
let lastNudge = false

/**
 * Whether to show the card, and Later, which puts it off a week. Each new chat starts with the last
 * answer, so the greeting doesn't move as the card comes back.
 */
export function useRecoveryNudge(): { asking: boolean; later: () => void } {
  const open = useStore((s) => s.recoveryCodeOpen)
  const chats = useStore((s) => s.chats.length)
  const [asking, setAsking] = useState(lastNudge)
  useEffect(() => {
    if (open) return
    let current = true
    void api.privacy.recoveryNudge().then(
      (ask) => {
        lastNudge = ask
        if (current) setAsking(ask)
      },
      () => {},
    )
    return () => {
      current = false
    }
  }, [open, chats])
  const later = (): void =>
    reportErrors(
      api.privacy.recoveryNudgeLater().then(() => {
        lastNudge = false
        setAsking(false)
      }),
    )
  return { asking, later }
}

export function RecoveryNudge({ later }: { later: () => void }) {
  const show = useStore((s) => s.setRecoveryCodeOpen)
  return (
    <div
      role="note"
      className="flex w-full max-w-lg flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-left text-sm"
    >
      <TriangleAlertIcon aria-hidden className="size-4 shrink-0 text-amber-700 dark:text-amber-400" />
      <div className="min-w-0 flex-1 basis-48">
        <div className="font-medium text-foreground">Save your recovery code</div>
        <div className="text-xs text-muted-foreground">
          Without it, a new Mac or a reset Keychain can’t open your chats
        </div>
      </div>
      <div className="ml-auto flex gap-1.5">
        <Button size="md" variant="ghost" onClick={later}>
          Later
        </Button>
        <Button size="md" variant="outline" onClick={() => show('show')}>
          Show code…
        </Button>
      </div>
    </div>
  )
}
