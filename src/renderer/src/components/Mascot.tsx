import { useEffect, useRef } from 'react'
import mascot from '@/assets/mascot.png'
import mascotEyes from '@/assets/mascot-eyes.png?inline'
import mascotFace from '@/assets/mascot-face.png?inline'
import incognitoMascot from '@/assets/mascot-incognito.png'
import incognitoEyes from '@/assets/mascot-incognito-eyes.png?inline'
import incognitoFace from '@/assets/mascot-incognito-face.png?inline'
import { reducedMotion } from '@/lib/motion'
import { cn } from '@/lib/utils'

/**
 * The plain face's box. The mask hangs below the chin, so the masked face takes this box and
 * overflows it downwards: nothing around it moves when a chat turns temporary.
 */
const BOX = 'relative block aspect-[232/219]'
const LAYER = 'absolute inset-x-0 top-0 w-full select-none'

/**
 * The face in a backwards cap, or masked for a temporary chat (`incognito`). Drawn by
 * scripts/make-icons.py from resources/mascot.png and resources/mascot-incognito.png.
 *
 * A `lively` one (the empty chat's) blinks every few seconds and, while `looking`, drops its eyes
 * to the composer below. It's drawn as its face and its eyes on top, so only the eyes move. With
 * Reduce Motion it stays still.
 */
export function Mascot({
  className,
  incognito,
  lively,
  looking,
}: {
  className?: string
  incognito?: boolean
  lively?: boolean
  looking?: boolean
}) {
  if (lively) return <LivelyMascot className={className} incognito={incognito} looking={looking} />
  if (!incognito) return <img src={mascot} alt="" draggable={false} className={cn('select-none', className)} />
  return (
    <span className={cn(BOX, className)}>
      <img src={incognitoMascot} alt="" draggable={false} className={LAYER} />
    </span>
  )
}

function LivelyMascot({
  className,
  incognito,
  looking,
}: {
  className?: string
  incognito?: boolean
  looking?: boolean
}) {
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const blink = (): void => {
      if (reducedMotion()) return
      for (const eyes of box.current?.querySelectorAll('.mascot-eyes') ?? [])
        eyes.animate([{ scale: '1 1' }, { scale: '1 0.1' }, { scale: '1 1' }], { duration: 130, easing: 'ease-in-out' })
    }
    // Every 3 to 7 s, and now and then twice. Not while the window is hidden.
    const schedule = (): void => {
      clearTimeout(timer)
      if (document.hidden) return
      timer = setTimeout(
        () => {
          blink()
          if (Math.random() < 0.3)
            timer = setTimeout(() => {
              blink()
              schedule()
            }, 260)
          else schedule()
        },
        3000 + Math.random() * 4000,
      )
    }
    document.addEventListener('visibilitychange', schedule)
    schedule()
    return () => {
      document.removeEventListener('visibilitychange', schedule)
      clearTimeout(timer)
    }
  }, [])
  // Both faces stay drawn, the other one unseen, so turning temporary never shows one face's eyes
  // on the other while a picture loads. They're inlined for the same reason.
  return (
    <span ref={box} className={cn(BOX, className)} data-looking={looking || undefined}>
      <Layers face={mascotFace} eyes={mascotEyes} origin="origin-[50%_60%]" hidden={incognito} />
      <Layers face={incognitoFace} eyes={incognitoEyes} origin="origin-[50%_51%]" hidden={!incognito} />
    </span>
  )
}

/** A face and its eyes, which blink about their middle (`origin`, how far down the picture). */
function Layers({ face, eyes, origin, hidden }: { face: string; eyes: string; origin: string; hidden?: boolean }) {
  return (
    <span className={cn(hidden && 'invisible')}>
      <img src={face} alt="" draggable={false} className={LAYER} />
      <img src={eyes} alt="" draggable={false} className={cn(LAYER, 'mascot-eyes', origin)} />
    </span>
  )
}
