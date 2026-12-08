import { useEffect, useRef, useState } from 'react'
import { MinusIcon, PlusIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { diagramSize } from '@shared/mermaid'

const ZOOMS = [0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2, 3]
const MIN = ZOOMS[0]!
const MAX = ZOOMS.at(-1)!

/**
 * A diagram enlarged: at its own size to start with, scrolling both ways, with − and + to zoom
 * and a pinch on the trackpad.
 */
export function DiagramView({
  svg,
  open,
  onOpenChange,
}: {
  svg: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [zoom, setZoom] = useState(1)
  const scroller = useRef<HTMLDivElement>(null)
  const size = diagramSize(svg) ?? { width: 600, height: 400 }
  const step = (direction: 1 | -1): void =>
    setZoom((z) =>
      direction === 1
        ? (ZOOMS.find((stop) => stop > z + 0.001) ?? MAX)
        : (ZOOMS.findLast((stop) => stop < z - 0.001) ?? MIN),
    )

  // A pinch arrives as a wheel event with Control held. Listened for directly: React's wheel
  // listener is passive, so it can't stop the page scrolling meanwhile.
  useEffect(() => {
    const element = scroller.current
    if (!open || !element) return
    const pinch = (event: WheelEvent): void => {
      if (!event.ctrlKey) return
      event.preventDefault()
      setZoom((z) => Math.min(MAX, Math.max(MIN, z * Math.exp(-event.deltaY / 100))))
    }
    element.addEventListener('wheel', pinch, { passive: false })
    return () => element.removeEventListener('wheel', pinch)
  }, [open])

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) setZoom(1)
      }}
    >
      <DialogContent className="gap-2 bg-popover p-3 sm:max-w-[calc(100vw-2rem)]">
        <DialogHeader className="flex-row items-center gap-1 pr-8 text-left">
          <DialogTitle className="mr-auto text-sm">Diagram</DialogTitle>
          <DialogDescription className="sr-only">
            The diagram at a larger size. Pinch or use − and + to zoom.
          </DialogDescription>
          <Button variant="quiet" size="icon-action" aria-label="Zoom out" title="Zoom out" onClick={() => step(-1)}>
            <MinusIcon className="size-3.5" />
          </Button>
          <Button
            variant="quiet"
            size="action"
            className="w-12 justify-center tabular-nums"
            title="Actual size"
            onClick={() => setZoom(1)}
          >
            {Math.round(zoom * 100)}%
          </Button>
          <Button variant="quiet" size="icon-action" aria-label="Zoom in" title="Zoom in" onClick={() => step(1)}>
            <PlusIcon className="size-3.5" />
          </Button>
        </DialogHeader>
        <div ref={scroller} className="max-h-[calc(100vh-7rem)] overflow-auto rounded-md bg-card p-3">
          <div
            className="diagram-zoom mx-auto"
            style={{ width: size.width * zoom }}
            // Mermaid's own SVG, drawn with securityLevel 'strict', which sanitises it.
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        </div>
      </DialogContent>
    </Dialog>
  )
}
