import { useEffect, useRef, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { keepHeight, lastHeight } from '@/lib/previews'
import { isPreviewHeight, isPreviewLink } from '@shared/html-preview'

/**
 * Scripts can run (once you ask: the page's policy decides), forms can be filled in (their policy
 * sends nothing), and nothing else: no `allow-same-origin`, so the page can't reach the app or
 * anything it stores, and no pop-ups or leaving the frame. Main also stops the frame going
 * anywhere but another preview.
 */
const SANDBOX = 'allow-scripts allow-forms'

/** A link from a preview waits this long after the last one, so a page's script can't open a stream of them. */
const LINK_GAP_MS = 1000

/**
 * A preview's page (main/previews.ts) in a sandboxed frame, on white as pages expect. With
 * `fit`, it's as tall as the page says it is, up to two-thirds of the window; otherwise it fills
 * what it's in. A link you click in it goes to `onLink`, to open as a reply's link does.
 */
export function PreviewFrame({
  url,
  title,
  fit,
  onLink,
}: {
  url: string
  title: string
  fit: boolean
  onLink: (href: string, text: string) => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(() => lastHeight(url) ?? 150)
  const lastLink = useRef(0)
  // The latest onLink, without listening again each time the block renders.
  const follow = useRef(onLink)
  useEffect(() => {
    follow.current = onLink
  })
  useEffect(() => {
    const heard = (event: MessageEvent): void => {
      // Only this frame's page.
      if (event.source !== frame.current?.contentWindow) return
      if (fit && isPreviewHeight(event.data)) {
        keepHeight(url, event.data.height)
        setHeight(event.data.height)
      } else if (isPreviewLink(event.data)) {
        // Only just after you've clicked or pressed a key in the frame, so a page's script can't
        // open links by itself: the click counts for the window too, and puts the focus in the frame,
        // which one on the window (say on Run scripts) doesn't.
        const clicked = navigator.userActivation.isActive && document.activeElement === frame.current
        if (!clicked || Date.now() - lastLink.current < LINK_GAP_MS) return
        lastLink.current = Date.now()
        follow.current(event.data.href, event.data.text)
      }
    }
    window.addEventListener('message', heard)
    return () => window.removeEventListener('message', heard)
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
  onLink,
}: {
  url: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onLink: (href: string, text: string) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[calc(100vh-2rem)] flex-col gap-2 bg-popover p-3 sm:max-w-[calc(100vw-2rem)]">
        <DialogHeader className="text-left">
          <DialogTitle className="text-sm">Preview</DialogTitle>
          <DialogDescription className="sr-only">The preview at a larger size.</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-hidden rounded-md">
          <PreviewFrame url={url} title="Preview, enlarged" fit={false} onLink={onLink} />
        </div>
      </DialogContent>
    </Dialog>
  )
}
