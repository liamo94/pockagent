import { useEffect, useRef, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { keepHeight, lastHeight } from '@/lib/previews'
import { isPreviewHeight } from '@shared/html-preview'

/**
 * Scripts run, forms can be filled in (their policy sends nothing), and nothing else: no
 * `allow-same-origin`, so the page can't reach the app or anything it stores, and no pop-ups or
 * leaving the frame. Main also stops the frame going anywhere but another preview.
 */
const SANDBOX = 'allow-scripts allow-forms'

/**
 * A preview's page (main/previews.ts) in a sandboxed frame, on white as pages expect. With
 * `fit`, it's as tall as the page says it is, up to two-thirds of the window; otherwise it fills
 * what it's in.
 */
export function PreviewFrame({ url, title, fit }: { url: string; title: string; fit: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(() => lastHeight(url) ?? 150)
  useEffect(() => {
    if (!fit) return
    const measured = (event: MessageEvent): void => {
      // Only this frame's page, and only its height.
      if (event.source !== frame.current?.contentWindow || !isPreviewHeight(event.data)) return
      keepHeight(url, event.data.height)
      setHeight(event.data.height)
    }
    window.addEventListener('message', measured)
    return () => window.removeEventListener('message', measured)
  }, [url, fit])
  return (
    <iframe
      ref={frame}
      src={url}
      title={title}
      sandbox={SANDBOX}
      className="block w-full border-0 bg-white"
      style={
        fit ? { height: Math.min(Math.max(height, 40), Math.round(window.innerHeight * 0.66)) } : { height: '100%' }
      }
    />
  )
}

/** A preview enlarged, in a dialog nearly as big as the window. */
export function PreviewDialog({
  url,
  open,
  onOpenChange,
}: {
  url: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[calc(100vh-2rem)] flex-col gap-2 bg-popover p-3 sm:max-w-[calc(100vw-2rem)]">
        <DialogHeader className="text-left">
          <DialogTitle className="text-sm">Preview</DialogTitle>
          <DialogDescription className="sr-only">The preview at a larger size.</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-hidden rounded-md">
          <PreviewFrame url={url} title="Preview, enlarged" fit={false} />
        </div>
      </DialogContent>
    </Dialog>
  )
}
