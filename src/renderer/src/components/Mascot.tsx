import mascot from '@/assets/mascot.png'
import incognitoMascot from '@/assets/mascot-incognito.png'
import { cn } from '@/lib/utils'

/**
 * The face in a backwards cap, or masked for a temporary chat (`incognito`). Drawn by
 * scripts/make-icons.py from resources/mascot.png and resources/mascot-incognito.png.
 */
export function Mascot({ className, incognito }: { className?: string; incognito?: boolean }) {
  if (!incognito)
    return <img src={mascot} alt="" draggable={false} className={cn('select-none', className)} />
  // The mask hangs below the chin, so it takes the plain face's box and overflows it downwards:
  // nothing around it moves when a chat turns temporary.
  return (
    <span className={cn('relative block aspect-[232/219]', className)}>
      <img src={incognitoMascot} alt="" draggable={false} className="absolute inset-x-0 top-0 w-full select-none" />
    </span>
  )
}
