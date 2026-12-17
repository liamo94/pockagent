
import {
  CircleCheckIcon,
  InfoIcon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { Spinner } from "./spinner"

// The theme comes in as a prop from our own appearance setting.
const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Spinner />,
      }}
      style={
        {
          // pockagent: the toast's own colours (styles.css), white in light mode and raised in dark.
          "--normal-bg": "var(--toast)",
          "--normal-text": "var(--toast-foreground)",
          "--normal-border": "var(--toast-border)",
          // The most a pill (styles.css) may widen to, in the expanded window; Sonner's is 356px.
          "--width": "min(440px, calc(100vw - 32px))",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
