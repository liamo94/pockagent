import { useEffect, useState, type MouseEvent } from 'react'
import { toast } from 'sonner'
import { CopyIcon, DownloadIcon, ImageIcon, ImageOffIcon, PencilIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { api } from '@/lib/api'
import { imagePng, loadedImage, loadImage } from '@/lib/reply-images'
import { useFold } from '@/lib/store'
import { cn } from '@/lib/utils'
import { decodeDataUrl, imageFileName, imageKey, replyImage } from '@shared/reply-images'

/**
 * An image in a reply (shared/reply-images.ts). One written into the reply shows straight away.
 * One from the web shows as a card naming its site until you click Load: then main fetches it,
 * and it stays loaded for the session. Shown, it's a ShownImage. Spans throughout, since an image
 * sits inside a paragraph.
 */
export function ReplyImage({ src, alt, messageId }: { src: string; alt: string; messageId: string }) {
  const image = replyImage(src)
  const [wanted, setWanted] = useFold(image.kind === 'web' ? imageKey(messageId, image.url) : '')
  const [shown, setShown] = useState(() => (image.kind === 'web' ? loadedImage(image.url)?.url : undefined))
  const [failed, setFailed] = useState<string | null>(null)
  /** Counts Try again, so a failed image is fetched again. */
  const [attempt, setAttempt] = useState(0)
  const url = image.kind === 'inline' ? image.src : image.kind === 'web' ? image.url : ''

  useEffect(() => {
    if (image.kind !== 'web' || !wanted) return
    let current = true
    void loadImage(url).then(
      (loaded) => current && setShown(loaded.url),
      (error: Error) => current && setFailed(error.message),
    )
    return () => {
      current = false
    }
  }, [image.kind, url, wanted, attempt])

  const label = alt || 'Image'
  if (image.kind === 'blocked')
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs text-muted-foreground">
        <ImageOffIcon className="size-3.5" /> {label}
      </span>
    )

  const display = image.kind === 'inline' ? image.src : shown
  if (!display) {
    const loading = wanted && !failed
    return (
      <span
        title={url}
        className="inline-flex max-w-full items-center gap-2 rounded-lg border bg-card/50 px-2.5 py-1.5 align-middle text-xs"
      >
        <ImageIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0">
          <span className="block truncate text-foreground">{label}</span>
          <span className={failed ? 'block text-destructive' : 'block truncate text-muted-foreground'}>
            {failed ?? (image.kind === 'web' ? image.site : '')}
          </span>
        </span>
        <Button
          size="xs"
          variant="outline"
          disabled={loading}
          title={`Load this image from ${image.kind === 'web' ? image.site : 'the web'}. Until then, it doesn’t know you’re reading.`}
          onClick={() => {
            setFailed(null)
            setWanted(true)
            setAttempt((n) => n + 1)
          }}
        >
          {loading ? <Spinner className="size-3" /> : null}
          {failed ? 'Try again' : 'Load'}
        </Button>
      </span>
    )
  }

  return (
    <ShownImage
      display={display}
      alt={alt}
      label={label}
      bytes={() => (image.kind === 'web' ? loadImage(url) : Promise.resolve(decodeDataUrl(image.src)!))}
      // Once a few dozen other web images have loaded, this one's address is let go
      // (renderer/src/lib/reply-images.ts): load it again before using it.
      address={async () => (image.kind === 'web' ? (await loadImage(url)).url : display)}
      onAddress={setShown}
      fileName={imageFileName(url)}
    />
  )
}

/**
 * An image that's showing: it fits the reply's width and at most 320 px of height, and a click
 * enlarges it. Copy and Save hang under it on hover, as a table's do, so they never cover a small
 * one. `bytes` gives the file for Save; `address` one the window can show for Copy and enlarging,
 * which `onAddress` hears of when it changed. Spans throughout, since an image sits inside a paragraph.
 */
export function ShownImage({
  display,
  alt,
  label,
  bytes,
  address,
  onAddress,
  fileName,
  className,
  onError,
  onEdit,
}: {
  display: string
  alt: string
  label: string
  bytes: () => Promise<{ mediaType: string; data: Uint8Array }>
  address?: () => Promise<string>
  onAddress?: (url: string) => void
  /** What Save suggests, without the extension, which main adds. */
  fileName: string
  className?: string
  /** It didn't load. */
  onError?: () => void
  /** Edit this (14.7), on a picture a model made. */
  onEdit?: () => void
}) {
  const [enlarged, setEnlarged] = useState(false)
  const current = address ?? (() => Promise.resolve(display))
  const stop = (event: MouseEvent): void => {
    // An image inside a link: these act on the image, not the link.
    event.preventDefault()
    event.stopPropagation()
  }
  const copy = (event: MouseEvent): void => {
    stop(event)
    void current()
      .then(imagePng)
      .then((png) => api.clipboard.writeImage(png))
      .then(
        () => toast('Image copied.'),
        (error: Error) => toast.error(error.message),
      )
  }
  const save = (event: MouseEvent): void => {
    stop(event)
    void bytes()
      .then(({ mediaType, data }) => api.attachments.saveAs({ kind: 'image', name: fileName, mediaType, data }))
      .then(
        (saved) => saved && toast(`Saved ${saved}.`),
        (error: Error) => toast.error(error.message),
      )
  }
  return (
    <span className={cn('group/image relative inline-block max-w-full align-top', className)}>
      <img
        src={display}
        alt={alt}
        title={alt || undefined}
        onError={onError}
        onClick={(event) => {
          stop(event)
          void current().then((url) => onAddress?.(url), () => {})
          setEnlarged(true)
        }}
        className="block max-h-80 max-w-full cursor-zoom-in rounded-md object-contain"
      />
      <span
        data-no-find
        className="absolute top-full right-1 z-10 flex rounded-b-md border border-t-0 bg-background px-0.5 opacity-0 transition-opacity group-focus-within/image:opacity-100 group-hover/image:opacity-100"
      >
        <Button variant="quiet" size="icon-action" aria-label="Copy image" title="Copy image" onClick={copy}>
          <CopyIcon className="size-3.5" />
        </Button>
        <Button variant="quiet" size="icon-action" aria-label="Save image" title="Save image…" onClick={save}>
          <DownloadIcon className="size-3.5" />
        </Button>
        {onEdit && (
          <Button
            variant="quiet"
            size="icon-action"
            aria-label="Edit this"
            title="Edit this: attach it and say what to change"
            onClick={(event) => {
              stop(event)
              onEdit()
            }}
          >
            <PencilIcon className="size-3.5" />
          </Button>
        )}
      </span>
      <Dialog open={enlarged} onOpenChange={setEnlarged}>
        <DialogContent className="gap-2 bg-popover p-3 sm:max-w-[calc(100vw-2rem)]">
          <DialogHeader className="pr-8 text-left">
            <DialogTitle className="truncate text-sm">{label}</DialogTitle>
            <DialogDescription className="sr-only">The image at its own size.</DialogDescription>
          </DialogHeader>
          <div className="max-h-[calc(100vh-7rem)] overflow-auto rounded-md">
            <img src={display} alt={alt} className="mx-auto max-w-none" />
          </div>
        </DialogContent>
      </Dialog>
    </span>
  )
}
