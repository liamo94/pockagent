import { alreadyHere, whatImportAdds } from '@shared/import-summary'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cancelImport, confirmImport } from '@/lib/data'
import { useStore } from '@/lib/store'

/**
 * Says what importing a pockagent export adds (11.4) before anything is added: new chats, new
 * messages in chats you have, and the setup that's new. What's here already stays as it is.
 */
export function ImportDialog() {
  const summary = useStore((s) => s.importing)
  const adds = summary && whatImportAdds(summary)
  // With nothing to add, "everything is here" says it all.
  const kept = adds && summary && alreadyHere(summary)
  return (
    <Dialog open={!!summary} onOpenChange={(open) => !open && cancelImport()}>
      <DialogContent className="gap-3 bg-popover p-4 sm:max-w-md">
        <DialogHeader className="text-left">
          <DialogTitle className="text-base">
            {adds ? `Import ${summary.file}?` : `Nothing new in ${summary?.file ?? ''}`}
          </DialogTitle>
          <DialogDescription>
            {adds ? `It adds ${adds}.` : 'Everything in it is here already.'}
            {kept && ` ${kept}`}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={cancelImport}>
            {adds ? 'Cancel' : 'OK'}
          </Button>
          {adds && (
            <Button autoFocus onClick={confirmImport}>
              Import
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
