import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Slot } from "radix-ui"

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-all outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        // pockagent: one set of states (12.4): hover grey, pressed a step darker; the accent tint only
        // for what's selected.
        default: "bg-primary text-primary-foreground hover:bg-primary/90 active:bg-primary/80",
        // pockagent: the send button, in the theme's brand colour (12.7). Other buttons stay black
        // or white, so red doesn't read as danger.
        brand: "bg-brand text-on-brand hover:bg-brand/90 active:bg-brand/80",
        destructive:
          "bg-destructive text-white hover:bg-destructive/90 active:bg-destructive/80 focus-visible:ring-destructive/20 dark:bg-destructive/60 dark:focus-visible:ring-destructive/40",
        // pockagent: removing things (Delete, Remove, Disconnect): a bordered button with red text.
        // Filled red only inside a confirmation (ConfirmButton's second click).
        "destructive-outline":
          "border bg-background text-destructive shadow-xs hover:bg-destructive/10 active:bg-destructive/15 dark:border-input dark:bg-input/30 dark:hover:bg-destructive/15",
        outline:
          "border bg-background shadow-xs hover:bg-muted active:bg-pressed dark:border-input dark:bg-input/30 dark:hover:bg-muted dark:active:bg-pressed",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-pressed active:bg-pressed",
        ghost:
          "hover:bg-muted active:bg-pressed",
        link: "text-primary underline-offset-4 hover:underline",
        // pockagent: the small actions beside and under messages (Copy, Regenerate, Edit).
        quiet:
          "font-normal text-muted-foreground hover:bg-muted hover:text-foreground active:bg-pressed",
      },
      // pockagent: heights from the control scale in styles.css (12.4): xs 24, sm 28, md 32,
      // default 36px.
      size: {
        default: "h-control-lg px-4 py-2 has-[>svg]:px-3",
        xs: "h-control-xs gap-1 rounded-md px-2 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-control-sm gap-1.5 rounded-md px-3 has-[>svg]:px-2.5",
        md: "h-control-md gap-1.5 rounded-md px-3 has-[>svg]:px-2.5",
        lg: "h-10 rounded-md px-6 has-[>svg]:px-4",
        icon: "size-control-lg",
        "icon-xs": "size-control-xs rounded-md [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-control-sm",
        "icon-md": "size-control-md",
        "icon-lg": "size-10",
        // pockagent: for the quiet variant.
        action: "gap-1 rounded-sm px-1.5 py-0.5 text-xs",
        "icon-action": "rounded-sm p-1",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
