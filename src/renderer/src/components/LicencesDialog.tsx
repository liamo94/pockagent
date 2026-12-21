import { useEffect, useMemo, useState } from 'react'
import { ChevronRightIcon } from 'lucide-react'
import { toast } from 'sonner'
import type { Licence } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { api, reportErrors } from '@/lib/api'

const LICENSE_URL = 'https://github.com/liamo94/pockagent/blob/main/LICENSE'
const TRADEMARKS_URL = 'https://github.com/liamo94/pockagent/blob/main/TRADEMARKS.md'

/**
 * Settings → About → Licences (13.5b): pockagent's own licence, and every library it carries with
 * the licence and notices it asks to ship (core/licences/collect.ts). Each opens to its text.
 */
export function LicencesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [list, setList] = useState<Licence[] | null>(null)
  const [query, setQuery] = useState('')
  useEffect(() => {
    if (open && !list) reportErrors(api.licences.list().then(setList))
  }, [open, list])
  const shown = useMemo(() => {
    const words = query.trim().toLowerCase()
    return (list ?? []).filter((l) => !words || `${l.name} ${l.licence}`.toLowerCase().includes(words))
  }, [list, query])

  const openChromium = (): void =>
    reportErrors(
      api.licences.openChromium().then((opened) => {
        if (!opened) toast('Chromium’s licences come with the built app, not a dev build.')
      }),
    )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* The theme's background lets the window's blur through, so the dialog uses the popover's. */}
      <DialogContent className="flex max-h-[85vh] flex-col gap-3 bg-popover p-4 sm:max-w-lg">
        <DialogHeader className="text-left">
          <DialogTitle className="text-base">Licences</DialogTitle>
          <DialogDescription>
            pockagent’s code is under the{' '}
            <a href={LICENSE_URL} target="_blank" rel="noreferrer" className="text-link underline">
              MIT licence
            </a>
            ; its name and icon aren’t (
            <a href={TRADEMARKS_URL} target="_blank" rel="noreferrer" className="text-link underline">
              trademarks
            </a>
            ). It’s built on Electron and Chromium and the libraries below, each under its own licence.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a library"
            aria-label="Find a library"
            className="h-8"
          />
          <Button variant="outline" size="sm" onClick={openChromium}>
            Chromium’s licences
          </Button>
        </div>
        <ul className="-mx-1 min-h-0 flex-1 overflow-y-auto text-sm" aria-label="Libraries">
          {list && shown.length === 0 && <li className="px-1 py-2 text-muted-foreground">None match.</li>}
          {shown.map((l) => (
            <li key={`${l.name}@${l.version}`}>
              <details className="group rounded-md px-1">
                <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md py-1 [&::-webkit-details-marker]:hidden">
                  <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
                  <span className="min-w-0 truncate">{l.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{l.version}</span>
                  <span className="ml-auto shrink-0 pl-2 text-xs text-muted-foreground">{licenceName(l.licence)}</span>
                </summary>
                <div className="mb-2 ml-5 flex flex-col gap-1.5">
                  <a
                    href={l.source}
                    target="_blank"
                    rel="noreferrer"
                    className="self-start text-xs text-link underline-offset-2 hover:underline"
                  >
                    Source
                  </a>
                  <pre className="max-h-64 overflow-y-auto rounded-md bg-muted p-2 font-mono text-[11px] leading-snug whitespace-pre-wrap select-text">
                    {l.text || `${licenceName(l.licence)}. The package has no licence file of its own.`}
                  </pre>
                </div>
              </details>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}

/** "(MIT OR Apache-2.0)" as "MIT or Apache-2.0"; "SEE LICENSE" (the Agent SDK's) as its own terms. */
function licenceName(licence: string): string {
  if (licence === 'SEE LICENSE') return 'Its own terms'
  return licence
    .replace(/[()]/g, '')
    .replace(/\s+OR\s+/gi, ' or ')
    .replace(/\s+AND\s+/gi, ' and ')
}
