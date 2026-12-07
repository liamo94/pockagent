import { AudioLinesIcon, GlobeIcon } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useStore } from '@/lib/store'

const ABOUT = {
  audio: {
    icon: AudioLinesIcon,
    about: 'The model reads this transcript in place of the audio.',
    empty: 'No speech was found in it.',
  },
  page: {
    icon: GlobeIcon,
    about: 'What the model reads of the page: its article, as Markdown.',
    empty: 'No text was found on the page.',
  },
}

/** What the model reads in place of an attachment: an audio file's transcript, or a page's text. */
export function AttachmentTextDialog() {
  const shown = useStore((s) => s.attachmentText)
  const showAttachmentText = useStore((s) => s.showAttachmentText)
  const { icon: Icon, about, empty } = ABOUT[shown?.kind ?? 'audio']
  return (
    <Dialog open={!!shown} onOpenChange={(open) => !open && showAttachmentText(null)}>
      {/* The theme's background lets the window's blur through, so the dialog uses the popover's. */}
      <DialogContent className="gap-3 bg-popover p-4 sm:max-w-lg">
        <DialogHeader className="text-left">
          <DialogTitle className="flex min-w-0 items-center gap-1.5 text-base">
            <Icon className="size-4 shrink-0 text-teal" /> <span className="truncate">{shown?.name}</span>
          </DialogTitle>
          <DialogDescription>{about}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[50vh] overflow-y-auto text-sm whitespace-pre-wrap select-text">
          {shown?.text || empty}
        </div>
      </DialogContent>
    </Dialog>
  )
}
