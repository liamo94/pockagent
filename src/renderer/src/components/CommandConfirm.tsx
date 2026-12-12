import { useEffect, useState } from 'react'
import { shortPath } from '@shared/folders'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api } from '@/lib/api'
import { answerAllow } from '@/lib/shell'
import { useStore } from '@/lib/store'

/**
 * The first `!` command in a folder asks before it runs (8.5): it runs on your Mac with your
 * permissions, so it can change or delete files there as Terminal can. Yes is remembered for the
 * folder; Settings → Privacy lists them.
 */
export function CommandConfirm() {
  const folder = useStore((s) => s.commandConfirm)
  const home = useStore((s) => s.home)
  const [shell, setShell] = useState('zsh')
  useEffect(() => {
    if (folder) void api.shell.shell().then(setShell, () => {})
  }, [folder])
  const where = folder ? shortPath(folder, home) : ''
  return (
    <Dialog open={!!folder} onOpenChange={(open) => !open && void answerAllow(false)}>
      <DialogContent className="gap-3 bg-popover p-4 sm:max-w-md">
        <DialogHeader className="text-left">
          <DialogTitle className="text-base">Run commands in {where}?</DialogTitle>
          <DialogDescription>
            What you type after <code>!</code> runs in {where}, in your login shell ({shell}), and what it prints is
            attached to your message. It can change or delete files there, as Terminal can. You’re asked once per
            folder; Settings → Privacy lists the folders you’ve allowed.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={() => void answerAllow(false)}>
            Cancel
          </Button>
          <Button autoFocus onClick={() => void answerAllow(true)}>
            Allow and run
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
