import * as React from "react"
import { cn } from "@/lib/utils"
import { Tooltip as TooltipPrimitive } from "radix-ui"
import { snugWidth, TIP_CLASS, TipText } from "@/components/Tip"

function TooltipProvider({
  delayDuration = 0,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  )
}

function Tooltip({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

function TooltipTrigger({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

/** All its children as one string, if they're only words ("New", " (⌘N)"). */
function wordsOf(children: React.ReactNode): string | null {
  const parts = React.Children.toArray(children)
  return parts.every((part) => typeof part === "string" || typeof part === "number") ? parts.join("") : null
}

function TooltipContent({
  className,
  sideOffset = 4,
  children,
  ref,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  const words = wordsOf(children)
  // pockagent: a shortcut in the words shows as a key, and the box is as wide as its longest line
  // (components/Tip.tsx). No arrow: it can't carry the edge.
  const own = React.useCallback(
    (el: HTMLDivElement | null) => {
      if (el) snugWidth(el)
      if (typeof ref === "function") ref(el)
      else if (ref) ref.current = el
    },
    [ref, children]
  )
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        ref={own}
        className={cn(
          TIP_CLASS,
          "z-50 origin-(--radix-tooltip-content-transform-origin) animate-in fade-in-0 zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95",
          className
        )}
        aria-label={words ?? undefined}
        {...props}
      >
        <div data-tip-body>{words === null ? children : <TipText text={words} />}</div>
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider }
