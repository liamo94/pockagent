import { useEffect, useState } from 'react'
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
import { useStore } from '@/lib/store'

/**
 * The recovery code (7.17), from Settings → Privacy or ⌘K: the key your chats are encrypted with,
 * to keep somewhere safe. It unlocks them on a new Mac, or here if the Keychain loses their key.
 */
export function RecoveryCodeDialog() {
  const open = useStore((s) => s.recoveryCodeOpen)
  const setOpen = useStore((s) => s.setRecoveryCodeOpen)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="gap-3 bg-popover p-4 sm:max-w-md">
        {open && <Code close={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function Code({ close }: { close: () => void }) {
  const [code, setCode] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    api.privacy.recoveryCode().then(
      (c) => current && setCode(c),
      (error: Error) => toast.error(error.message),
    )
    return () => {
      current = false
    }
  }, [])

  const groups = code?.split('-') ?? []
  return (
    <>
      <DialogHeader className="text-left">
        <DialogTitle className="text-base">Recovery code</DialogTitle>
        <DialogDescription>
          Your chats are encrypted with a key only this Mac’s Keychain can read. This code is that key. Keep it in your
          password manager: on a new Mac, copy pockagent’s data folder across and enter it there.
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
        <Button
          variant="secondary"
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
