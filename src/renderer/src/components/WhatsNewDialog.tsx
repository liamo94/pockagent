import { SparklesIcon } from 'lucide-react'
import { RELEASES_URL, versionNotes } from '@shared/updates'
import { Markdown } from '@/components/Markdown'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useStore } from '@/lib/store'
// The notes ship inside the app: tagging a release (pnpm changelog release) names its section.
import changelog from '../../../../CHANGELOG.md?raw'

/** "What's new" from the "Updated to …" toast (13.4): that version's notes from CHANGELOG.md. */
export function WhatsNewDialog() {
  const version = useStore((s) => s.whatsNew)
  const showWhatsNew = useStore((s) => s.showWhatsNew)
  const notes = version ? versionNotes(changelog, version) : null
  return (
    <Dialog open={!!version} onOpenChange={(open) => !open && showWhatsNew(null)}>
      {/* The theme's background lets the window's blur through, so the dialog uses the popover's. */}
      <DialogContent className="gap-3 bg-popover p-4 sm:max-w-lg">
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-1.5 text-base">
            <SparklesIcon className="size-4 shrink-0 text-brand" /> What’s new in {version}
          </DialogTitle>
          <DialogDescription>
            Every version’s changes are on{' '}
            <a href={RELEASES_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2">
              GitHub
            </a>
            .
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[55vh] overflow-y-auto text-sm select-text">
          {notes ? <Markdown text={notes} /> : <p className="text-muted-foreground">This version has no notes.</p>}
        </div>
      </DialogContent>
    </Dialog>
  )
}
