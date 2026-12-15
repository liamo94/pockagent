import { useState } from 'react'
import { UsersIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useStore } from '@/lib/store'

/**
 * Names a recording's speakers (8.14): "Speaker 1" becomes "Sam" in what the model reads. The
 * transcript keeps its labels, so the names can change, and a name left empty stays Speaker N.
 */
export function NameSpeakersDialog() {
  const naming = useStore((s) => s.namingSpeakers)
  const audio = useStore((s) =>
    naming ? s.drafts[naming.to ?? '']?.attachments.find((p) => p.key === naming.key)?.input : undefined,
  )
  const nameSpeakers = useStore((s) => s.nameSpeakers)
  const open = !!naming && !!audio?.audio?.speakers
  // A recording told apart in 15-minute parts numbers its voices afresh in each (joinParts).
  const parts = !!audio?.audio?.transcript.startsWith('[Part ')
  return (
    <Dialog open={open} onOpenChange={(next) => !next && nameSpeakers(null)}>
      <DialogContent className="gap-3 bg-popover p-4 sm:max-w-sm">
        <DialogHeader className="text-left">
          <DialogTitle className="flex min-w-0 items-center gap-1.5 text-base">
            <UsersIcon className="size-4 shrink-0 text-brand" /> <span className="truncate">Name speakers</span>
          </DialogTitle>
          <DialogDescription>
            The model reads these names in place of Speaker 1, 2… in {audio?.name}. Leave one empty to keep its number.
            {parts &&
              ' It went in parts, and each numbers its voices afresh, so a name is only sure to be right in the first part.'}
          </DialogDescription>
        </DialogHeader>
        {/* Keyed by the recording, so the fields start from its names each time it opens. */}
        {open && <NameFields key={`${naming.to}:${naming.key}`} />}
      </DialogContent>
    </Dialog>
  )
}

function NameFields() {
  const naming = useStore((s) => s.namingSpeakers)!
  const audio = useStore((s) => s.drafts[naming.to ?? '']?.attachments.find((p) => p.key === naming.key)?.input.audio)
  const [names, setNames] = useState<Record<number, string>>(() => ({ ...audio?.names }))
  const count = audio?.speakers ?? 0
  const save = (): void => {
    const kept = Object.fromEntries(Object.entries(names).filter(([, name]) => name.trim()))
    useStore.getState().updateDraft(naming.to, (draft) => ({
      ...draft,
      attachments: draft.attachments.map((p) =>
        p.key === naming.key && p.input.audio
          ? {
              ...p,
              input: {
                ...p.input,
                audio: { ...p.input.audio, ...(Object.keys(kept).length ? { names: kept } : { names: undefined }) },
              },
            }
          : p,
      ),
    }))
    useStore.getState().nameSpeakers(null)
  }
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      {Array.from({ length: count }, (_, i) => i + 1).map((n) => (
        <label key={n} className="flex items-center gap-2 text-sm">
          <span className="w-20 shrink-0 text-muted-foreground">Speaker {n}</span>
          <Input
            autoFocus={n === 1}
            value={names[n] ?? ''}
            placeholder="Name"
            aria-label={`Name for Speaker ${n}`}
            onChange={(e) => setNames((now) => ({ ...now, [n]: e.target.value }))}
          />
        </label>
      ))}
      <div className="flex justify-end pt-1">
        <Button type="submit" size="md">
          Save names
        </Button>
      </div>
    </form>
  )
}
