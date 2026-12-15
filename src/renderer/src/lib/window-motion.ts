import type { CSSProperties } from 'react'
import { HIDE_MS, HIDE_SCALE, OPEN_MS, OPEN_SCALE } from '@shared/window-motion'
import { useStore } from './store'

/** The same curves as main's fade (`fadeOpacity`): out as it opens, in as it hides. */
const EASE_OUT = 'cubic-bezier(0.33, 1, 0.68, 1)'
const EASE_IN = 'cubic-bezier(0.11, 0, 0.5, 0)'

/**
 * The style for the window's content as the window opens or hides (12.12): it grows from 96% as
 * main fades the window in, and shrinks to 98% as it fades out. Nothing while it's still, since a
 * transform would make the content the frame for anything fixed inside it.
 */
export function useWindowMotion(): CSSProperties | undefined {
  const motion = useStore((s) => s.windowMotion)
  if (!motion) return undefined
  const transformOrigin = motion.origin ? `${motion.origin.x}px ${motion.origin.y}px` : 'center'
  switch (motion.phase) {
    case 'from':
      return { transform: `scale(${OPEN_SCALE})`, transformOrigin }
    case 'in':
      return { transform: 'scale(1)', transformOrigin, transition: `transform ${OPEN_MS}ms ${EASE_OUT}` }
    case 'out':
      return { transform: `scale(${HIDE_SCALE})`, transformOrigin, transition: `transform ${HIDE_MS}ms ${EASE_IN}` }
  }
}
