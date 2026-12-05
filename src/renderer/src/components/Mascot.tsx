import mascot from '@/assets/mascot.png'
import { cn } from '@/lib/utils'

/** The face in a backwards cap. Drawn by scripts/make-icons.py from resources/mascot.png. */
export function Mascot({ className }: { className?: string }) {
  return <img src={mascot} alt="" draggable={false} className={cn('select-none', className)} />
}
