import { SparklesIcon } from 'lucide-react'
import { notesSince, RELEASES_URL } from '@shared/updates'
import { Markdown } from '@/components/Markdown'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useStore } from '@/lib/store'
// The notes ship inside the app: tagging a release (pnpm changelog release) names its section.
import changelog from '../../../../CHANGELOG.md?raw'

/**
 * "What's new" from the "Updated to …" toast (13.4): CHANGELOG.md's notes for every version since
 * the one you last ran, so skipping a version, or a beta before its release, misses nothing.
 */
export function WhatsNewDialog() {
  const update = useStore((s) => s.whatsNew)
  const showWhatsNew = useStore((s) => s.showWhatsNew)
  const sections = update ? notesSince(changelog, update.from, update.version) : []
  return (
    <Dialog open={!!update} onOpenChange={(open) => !open && showWhatsNew(null)}>
      {/* The theme's background lets the window's blur through, so the dialog uses the popover's. */}
      <DialogContent className="gap-3 bg-popover p-4 sm:max-w-lg">
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-1.5 text-base">
            <SparklesIcon className="size-4 shrink-0 text-brand" /> What’s new in {update?.version}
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
          {sections.length === 0 && <p className="text-muted-foreground">This version has no notes.</p>}
          {sections.length === 1 && <Markdown text={sections[0]!.notes} />}
          {/* Versions you skipped, each under its own heading. */}
          {sections.length > 1 &&
            sections.map(({ version, notes }) => (
              <section key={version} aria-label={version} className="not-first:mt-4">
                <h3 className="mb-1 font-semibold">{version}</h3>
                <Markdown text={notes} />
              </section>
            ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
