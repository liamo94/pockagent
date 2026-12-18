import { useEffect, useRef } from 'react'
import mascot from '@/assets/mascot.png'
import mascotEyes from '@/assets/mascot-eyes.png'
import mascotFace from '@/assets/mascot-face.png'
import incognitoMascot from '@/assets/mascot-incognito.png'
import incognitoEyes from '@/assets/mascot-incognito-eyes.png'
import incognitoFace from '@/assets/mascot-incognito-face.png'
import { cn } from '@/lib/utils'

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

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
  // The mask hangs below the chin, so it takes the plain face's box and overflows it downwards:
  // nothing around it moves when a chat turns temporary.
  return (
    <span className={cn('relative block aspect-[232/219]', className)}>
      <img src={incognitoMascot} alt="" draggable={false} className="absolute inset-x-0 top-0 w-full select-none" />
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
  const eyes = useRef<HTMLImageElement>(null)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const blink = (): void => {
      if (document.hidden || reducedMotion.matches) return
      eyes.current?.animate([{ scale: '1 1' }, { scale: '1 0.1' }, { scale: '1 1' }], {
        duration: 130,
        easing: 'ease-in-out',
      })
    }
    // Every 3 to 7 s, and now and then twice.
    const next = (): void => {
      timer = setTimeout(
        () => {
          blink()
          if (Math.random() < 0.3) setTimeout(blink, 260)
          next()
        },
        3000 + Math.random() * 4000,
      )
    }
    next()
    return () => clearTimeout(timer)
  }, [])
  const layer = 'absolute inset-x-0 top-0 w-full select-none'
  return (
    <span className={cn('relative block aspect-[232/219]', className)} data-looking={looking || undefined}>
      <img src={incognito ? incognitoFace : mascotFace} alt="" draggable={false} className={layer} />
      <img
        ref={eyes}
        src={incognito ? incognitoEyes : mascotEyes}
        alt=""
        draggable={false}
        // It blinks about its eyes' middle: 60% down the plain picture, 51% down the taller masked one.
        className={cn(layer, 'mascot-eyes', incognito ? 'origin-[50%_51%]' : 'origin-[50%_60%]')}
      />
    </span>
  )
}
