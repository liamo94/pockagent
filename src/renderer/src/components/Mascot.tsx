import mascot from '@/assets/mascot.png'
import incognitoMascot from '@/assets/mascot-incognito.png'
import { cn } from '@/lib/utils'

/**
 * The face in a backwards cap, or masked for a temporary chat (`incognito`). Drawn by
 * scripts/make-icons.py from resources/mascot.png and resources/mascot-incognito.png.
 */
export function Mascot({ className, incognito }: { className?: string; incognito?: boolean }) {
  return (
    <img src={incognito ? incognitoMascot : mascot} alt="" draggable={false} className={cn('select-none', className)} />
  )
}
