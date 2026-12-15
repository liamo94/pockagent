import { useEffect, useMemo, useState } from 'react'
import {
  AppWindowIcon,
  AudioLinesIcon,
  FileTextIcon,
  FolderIcon,
  GlobeIcon,
  ImageIcon,
  MessagesSquareIcon,
  SparklesIcon,
} from 'lucide-react'
import { seesImages } from '@shared/capabilities'
import { currentModelInfo } from '@shared/command-context'
import { documentRuns, pictureMarker, PICTURES_A_FILE, type PictureGoing } from '@shared/documents'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api, reportErrors } from '@/lib/api'
import { useStore, type AttachmentText, type AttachmentTextKind } from '@/lib/store'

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
  skill: {
    icon: SparklesIcon,
    about: 'The skill’s instructions, which go with the message for the model to follow.',
    empty: 'The skill has no instructions.',
  },
  app: {
    icon: AppWindowIcon,
    about: 'The line that tells the model which app you opened pockagent from.',
    empty: '',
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
    about:
      'The model reads this text in place of the file, with its pictures where they sat when it can see them, and its charts as tables. Formatting is left out.',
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
            <Icon className="size-4 shrink-0 text-brand" /> <span className="truncate">{shown?.name}</span>
          </DialogTitle>
          <DialogDescription>{about}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[50vh] overflow-y-auto text-sm whitespace-pre-wrap select-text">
          {shown?.pictures && shown.text ? (
            <WithPictures shown={shown} pictures={shown.pictures} />
          ) : (
            shown?.text || empty
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * A Word or PowerPoint file's text with each picture where it sat, named by the line the model
 * gets, and shown as the model would get it (8.10): only the pictures that go to this chat's
 * model, the others named with why not, as in the request (picturePlan).
 */
function WithPictures({
  shown,
  pictures,
}: {
  shown: AttachmentText
  pictures: NonNullable<AttachmentText['pictures']>
}) {
  const sees = useStore((s) => seesImages(currentModelInfo(s)))
  const { list, off } = pictures
  // How each would go, as picturePlan says, but for the cap on a whole request, which depends on the chat.
  const planned = useMemo(() => {
    let inFile = 0
    return list.map((p): PictureGoing => {
      if (p.unreadable) return 'unreadable'
      if (off) return 'off'
      if (!sees) return 'unseen'
      return inFile++ < PICTURES_A_FILE ? 'sent' : 'file-cap'
    })
  }, [list, off, sees])
  const [urls, setUrls] = useState<(string | null)[] | null>(null)
  useEffect(() => {
    const sending = planned.flatMap((going, i) => (going === 'sent' ? [i] : []))
    if (sending.length === 0) return
    let made: (string | null)[] = []
    let gone = false
    reportErrors(
      api.attachments
        .pictures(
          pictures.file,
          sending.map((i) => list[i]!.path),
        )
        .then((got) => {
          if (gone) return
          made = list.map(() => null)
          sending.forEach((at, n) => {
            const p = got[n]
            made[at] = p ? URL.createObjectURL(new Blob([p.data as BlobPart], { type: p.mediaType })) : null
          })
          setUrls(made)
        }),
    )
    return () => {
      gone = true
      for (const url of made) if (url) URL.revokeObjectURL(url)
    }
  }, [pictures.file, list, planned])
  const going = (i: number): PictureGoing => (planned[i] === 'sent' && urls && !urls[i] ? 'failed' : planned[i]!)
  const runs = documentRuns(
    shown.text,
    list,
    (i) => pictureMarker(list[i]!, i, going(i)),
    (i) => going(i) === 'sent',
  )
  return runs.map((run, i) =>
    'text' in run ? (
      <div key={i}>{run.text}</div>
    ) : urls ? (
      <img
        key={i}
        src={urls[run.picture]!}
        alt={list[run.picture]!.alt ?? ''}
        className="my-2 max-h-48 rounded-sm border"
      />
    ) : (
      <div key={i} className="my-2 h-24 w-36 animate-pulse rounded-sm border bg-muted" />
    ),
  )
}
