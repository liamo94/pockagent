import { AudioLinesIcon, FileTextIcon, FolderIcon, GlobeIcon, ImageIcon, MessagesSquareIcon } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useStore, type AttachmentTextKind } from '@/lib/store'

const ABOUT: Record<AttachmentTextKind, { icon: typeof FileTextIcon; about: string; empty: string }> = {
  audio: {
    icon: AudioLinesIcon,
    about: 'The model reads this transcript in place of the audio.',
    empty: 'No speech was found in it.',
  },
  chat: {
    icon: MessagesSquareIcon,
    about: 'What the model reads of the linked chat: its summary, or all of it as Markdown.',
    empty: 'The chat had nothing in it.',
  },
  page: {
    icon: GlobeIcon,
    about: 'What the model reads of the page: its article, as Markdown.',
    empty: 'No text was found on the page.',
  },
  pdf: {
    icon: FileTextIcon,
    about:
      'Its text, which the model gets when it can’t read the PDF itself or you chose text. Pages marked “read from a scan” were read on this Mac, and may have mistakes.',
    empty: 'It has no text to read, and none was found on its scanned pages.',
  },
  document: {
    icon: FileTextIcon,
    about: 'The model reads this text in place of the file. Pictures and formatting are left out.',
    empty: 'It has no text.',
  },
  image: {
    icon: ImageIcon,
    about: 'Models that can’t see images read this description in its place. Those that can get the image.',
    empty: 'It has no description.',
  },
  folder: {
    icon: FolderIcon,
    about: 'The folder’s tree. The files ticked in it follow as attachments of their own.',
    empty: 'It was empty.',
  },
}

/** What the model reads in place of an attachment: a transcript, a page's or a document's text, a folder's tree. */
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
