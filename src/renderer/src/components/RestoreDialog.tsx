import { useRef, useState, type KeyboardEvent } from 'react'
import { ArchiveRestoreIcon, KeyRoundIcon } from 'lucide-react'
import type { BackupChoice } from '@shared/types'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { chooseBackup } from '@/lib/data'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { FieldError } from './ErrorBox'
import { locale } from '@shared/locale'

const when = (at: number): string =>
  new Date(at).toLocaleString(locale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })

/**
 * Restore from a backup (11.7): pick one, newest first, and pockagent restarts with its chats and
 * settings, setting aside the ones it has. One from another Mac, or from before a new recovery
 * code, asks for its code.
 */
export function RestoreDialog() {
  const backups = useStore((s) => s.restoring)
  const setRestoring = useStore((s) => s.setRestoring)
  return (
    <Dialog open={!!backups} onOpenChange={(open) => !open && setRestoring(null)}>
      <DialogContent className="gap-3 bg-popover p-4 sm:max-w-md">
        <DialogHeader className="text-left">
          <DialogTitle className="text-base">Restore from a backup</DialogTitle>
          <DialogDescription>
            Your chats and settings become the backup’s, and pockagent restarts. The ones you have now are set aside in
            its data folder, so nothing is lost. API keys stay as they are.
          </DialogDescription>
        </DialogHeader>
        {/* Keyed, so a new list starts with nothing picked. */}
        {backups && <Picker key={backups.map((b) => b.path).join()} backups={backups} />}
      </DialogContent>
    </Dialog>
  )
}

function Picker({ backups }: { backups: BackupChoice[] }) {
  const [picked, setPicked] = useState<BackupChoice | null>(backups[0] ?? null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [restarting, setRestarting] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  // A radio group: Tab reaches the one picked, and the arrows move through them.
  const step = (e: KeyboardEvent): void => {
    const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]
    if (!by) return
    e.preventDefault()
    const at = backups.findIndex((b) => b.path === picked?.path)
    const next = Math.min(backups.length - 1, Math.max(0, at + by))
    setPicked(backups[next]!)
    list.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus()
  }
  const restore = (): void => {
    if (!picked) return
    setError(null)
    setRestarting(true)
    api.backups.restore(picked.path, picked.needsCode ? code : undefined).catch((e: Error) => {
      setError(e.message)
      setRestarting(false)
    })
  }
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        restore()
      }}
    >
      {backups.length === 0 ? (
        <p className="text-sm text-muted-foreground">No backups there.</p>
      ) : (
        <div
          ref={list}
          role="radiogroup"
          aria-label="Backups"
          onKeyDown={step}
          className="flex max-h-60 flex-col gap-1 overflow-y-auto"
        >
          {backups.map((b) => (
            <button
              key={b.path}
              type="button"
              role="radio"
              aria-checked={picked?.path === b.path}
              tabIndex={picked?.path === b.path ? 0 : -1}
              onClick={() => setPicked(b)}
              className={cn(
                'flex items-center gap-2 rounded-md border px-2 py-1.5 text-left text-sm hover:bg-muted active:bg-pressed',
                picked?.path === b.path && 'border-brand bg-brand/10',
              )}
            >
              <ArchiveRestoreIcon className="size-4 shrink-0 text-muted-foreground" />
              <span className="flex-1">
                {when(b.madeAt)}
                <span className="text-muted-foreground">
                  {' '}
                  · {b.chats} chat{b.chats === 1 ? '' : 's'}
                </span>
              </span>
              {b.needsCode && (
                <>
                  <KeyRoundIcon aria-hidden className="size-3.5 text-muted-foreground" />
                  <span className="sr-only">, needs its recovery code</span>
                </>
              )}
            </button>
          ))}
        </div>
      )}
      {picked?.needsCode && (
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground">
            This backup is from another Mac, or from before a new recovery code: enter the recovery code it was made
            with.
          </span>
          <Input
            // When the dialog opens on it, not while the arrows go through the list.
            autoFocus={picked === backups[0]}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Recovery code"
            aria-label="Recovery code"
            spellCheck={false}
            autoComplete="off"
            aria-invalid={!!error}
            className="font-mono"
          />
        </label>
      )}
      {error && <FieldError>{error}</FieldError>}
      <DialogFooter className="items-center sm:justify-between">
        <Button type="button" variant="ghost" onClick={() => void chooseBackup()}>
          Choose another backup…
        </Button>
        <Button type="submit" disabled={!picked || restarting || (picked.needsCode && !code.trim())}>
          {restarting ? 'Restarting…' : 'Restore and restart'}
        </Button>
      </DialogFooter>
    </form>
  )
}
