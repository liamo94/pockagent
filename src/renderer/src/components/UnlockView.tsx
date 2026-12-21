import { useEffect, useState, type FormEvent } from 'react'
import type { LockedProblem } from '@shared/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { FieldError } from './ErrorBox'
import { Mascot } from './Mascot'

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')

/**
 * What opens instead of the app when the chats can't be unlocked at launch (7.17,
 * main/unlock-window.ts): enter the recovery code, start fresh with the chats moved aside, try
 * again, or quit.
 * The chats stay as they are until you pick.
 */
export function UnlockView() {
  const [problem, setProblem] = useState<LockedProblem | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [freshening, setFreshening] = useState(false)

  useEffect(() => {
    void api.unlock.problem().then(setProblem)
    const dark = (): void => void document.documentElement.classList.toggle('dark', darkQuery.matches)
    dark()
    darkQuery.addEventListener('change', dark)
    return () => darkQuery.removeEventListener('change', dark)
  }, [])
  useEffect(() => {
    if (problem) document.documentElement.dataset.theme = problem.theme
  }, [problem])

  const run = async (call: () => Promise<unknown>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await call()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  const unlock = (event: FormEvent): void => {
    event.preventDefault()
    if (code.trim()) void run(() => api.unlock.recover(code))
  }

  if (!problem) return null
  // The file in Finder, rather than its path broken over five lines (12.16).
  const reveal = (
    <Button type="button" variant="link" size="md" className="h-auto p-0" onClick={() => void api.unlock.reveal()}>
      Show in Finder
    </Button>
  )
  return (
    <div className="flex h-screen flex-col gap-4 bg-background p-6 text-sm text-foreground">
      <div className="flex items-center gap-3">
        <Mascot className="w-9 shrink-0" />
        <h1 className="text-base font-semibold">pockagent can’t unlock your chats</h1>
      </div>
      {freshening ? (
        <>
          <p>Start with no chats?</p>
          <p className="text-muted-foreground">
            Your chats move aside, still encrypted, as <span className="font-mono text-xs">chats-locked-…sqlite</span>{' '}
            in the same folder ({reveal}). Your recovery code still opens them later: quit pockagent, put the file back
            as chats.sqlite, and enter the code when it asks.
          </p>
          {error && <FieldError>{error}</FieldError>}
          <div className="mt-auto flex justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setFreshening(false)}>
              Back
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => void run(() => api.unlock.startFresh())}>
              Start fresh
            </Button>
          </div>
        </>
      ) : (
        <form onSubmit={unlock} className="flex flex-1 flex-col gap-4">
          <p>
            {problem.message}{' '}
            {problem.reason === 'unreadable' &&
              'That happens on a new Mac, after a Keychain reset, or when macOS asked about pockagent’s Keychain entry and was told no. For that, try again and choose Always Allow. '}
            Your chats are still there, encrypted, in <span className="font-mono text-xs">chats.sqlite</span> ({reveal}
            ).
          </p>
          <label className="flex flex-col gap-1.5">
            <span>Enter your recovery code to unlock them:</span>
            <Input
              autoFocus
              value={code}
              onChange={(e) => {
                setCode(e.target.value)
                setError(null)
              }}
              placeholder="XXXX-XXXX-XXXX-…"
              spellCheck={false}
              autoComplete="off"
              aria-invalid={!!error}
              className="font-mono"
            />
          </label>
          {error && <FieldError className="-mt-2">{error}</FieldError>}
          <p className="text-xs text-muted-foreground">
            It’s in Settings → Privacy on the Mac these chats came from, if you didn’t save it.
          </p>
          <div className="mt-auto flex gap-2">
            {/* Start fresh sets the chats aside, so it reads as removing something (12.16). */}
            <Button type="button" variant="outline" disabled={busy} onClick={() => void run(() => api.unlock.quit())}>
              Quit
            </Button>
            {/* After a Keychain question answered no, or a database.key put back (pre-release review). */}
            <Button type="button" variant="outline" disabled={busy} onClick={() => void run(() => api.unlock.retry())}>
              Try again
            </Button>
            <Button type="button" variant="destructive-outline" disabled={busy} onClick={() => setFreshening(true)}>
              Start fresh…
            </Button>
            <Button type="submit" className="ml-auto" disabled={busy || !code.trim()}>
              Unlock
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}
