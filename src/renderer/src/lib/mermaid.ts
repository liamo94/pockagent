import { useSyncExternalStore } from 'react'
import type { Mermaid } from 'mermaid'
import { diagramSize, mermaidThemeVariables, standaloneSvg, type DiagramColors } from '@shared/mermaid'

/**
 * Draws Mermaid diagrams (shared/mermaid.ts). Mermaid is big, so it's loaded the first time a
 * reply has a diagram, in its own chunk, rather than with the app. Drawn diagrams are kept by
 * source and theme, so a message the list drops and draws again (MessageList) doesn't draw them
 * again.
 */

export type Drawn = { svg: string } | { error: string }

let loaded: Promise<Mermaid> | null = null
const load = (): Promise<Mermaid> => (loaded ??= import('mermaid').then((module) => module.default))

/** The theme a diagram was drawn for: the app's theme, light or dark, and what's laid over it. */
const themeOf = (): string => {
  const root = document.documentElement
  return `${root.dataset.theme ?? ''}:${root.classList.contains('dark')}:${root.dataset.accent ?? ''}`
}

/** The theme to draw diagrams in, changing when you pick another theme or light/dark changes. */
export function useDiagramTheme(): string {
  return useSyncExternalStore((changed) => {
    const observer = new MutationObserver(changed)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme', 'data-accent'],
    })
    return () => observer.disconnect()
  }, themeOf)
}

/** A CSS colour as `rgba(…)`, which Mermaid's colour maths reads (it can't read `oklch` or `var()`). */
function resolve(color: string): string {
  const canvas = new OffscreenCanvas(1, 1)
  const context = canvas.getContext('2d')!
  context.fillStyle = color
  context.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data
  return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${+(a! / 255).toFixed(2)})`
}

function colors(): DiagramColors {
  const style = getComputedStyle(document.documentElement)
  const value = (name: string): string => resolve(style.getPropertyValue(`--${name}`).trim() || 'transparent')
  return {
    background: value('background'),
    foreground: value('foreground'),
    card: value('card'),
    muted: value('muted'),
    mutedForeground: value('muted-foreground'),
    accent: value('accent'),
    accentForeground: value('accent-foreground'),
    primary: value('primary'),
    secondary: value('secondary'),
    border: value('border'),
    destructive: value('destructive'),
    fontFamily: style.getPropertyValue('--font-sans').trim() || 'sans-serif',
  }
}

/** The last diagrams drawn, newest last, once they're done. A few dozen covers any chat on screen. */
const drawn = new Map<string, { promise: Promise<Drawn>; done?: Drawn }>()
const KEEP = 50
/** Mermaid draws one diagram at a time; so do we, so a theme change can't land mid-diagram. */
let queue: Promise<unknown> = Promise.resolve()
let initializedFor = ''
let count = 0

/** `source` drawn as an SVG in `theme` (from `useDiagramTheme`), or why it couldn't be. */
export function drawDiagram(source: string, theme: string): Promise<Drawn> {
  const key = `${theme}\n${source}`
  const found = drawn.get(key)
  if (found) {
    drawn.delete(key)
    drawn.set(key, found)
    return found.promise
  }
  const entry: { promise: Promise<Drawn>; done?: Drawn } = { promise: queue.then(() => draw(source, theme)) }
  void entry.promise.then((done) => (entry.done = done))
  queue = entry.promise.catch(() => {})
  drawn.set(key, entry)
  if (drawn.size > KEEP) drawn.delete(drawn.keys().next().value!)
  return entry.promise
}

/**
 * The diagram if it's been drawn already, straight away, so a message drawn again shows it at
 * once rather than its source for a moment (and at another height).
 */
export const drawnAlready = (source: string, theme: string): Drawn | undefined => drawn.get(`${theme}\n${source}`)?.done

async function draw(source: string, theme: string): Promise<Drawn> {
  const mermaid = await load()
  if (initializedFor !== theme) {
    initializedFor = theme
    mermaid.initialize({
      startOnLoad: false,
      // Sanitises labels and turns off click handlers and links in diagrams.
      securityLevel: 'strict',
      // Labels as SVG text, not HTML: an SVG with HTML in it can't be drawn onto a canvas for Copy as image.
      htmlLabels: false,
      suppressErrorRendering: true,
      theme: 'base',
      themeVariables: mermaidThemeVariables(colors(), document.documentElement.classList.contains('dark')),
    })
  }
  const id = `pockagent-diagram-${++count}`
  try {
    await mermaid.parse(source)
    const { svg } = await mermaid.render(id, source)
    return { svg }
  } catch (error) {
    // Mermaid can leave the element it drew into behind when it fails.
    document.getElementById(id)?.remove()
    document.getElementById(`d${id}`)?.remove()
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * The diagram as a PNG at twice its size, on `background`, for Copy as image and Save as PNG.
 * Drawn through an `<img>`, which is why labels are SVG text (`htmlLabels: false`).
 */
export async function diagramPng(svg: string, background: string): Promise<Uint8Array> {
  const size = diagramSize(svg) ?? { width: 800, height: 600 }
  const url = URL.createObjectURL(new Blob([standaloneSvg(svg)], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const scale = 2
    const canvas = new OffscreenCanvas(Math.ceil(size.width * scale), Math.ceil(size.height * scale))
    const context = canvas.getContext('2d')!
    context.fillStyle = background
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const blob = await canvas.convertToBlob({ type: 'image/png' })
    return new Uint8Array(await blob.arrayBuffer())
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** The colour behind a diagram on the page, for its images: the card colour of the theme. */
export const diagramBackground = (): string => colors().card
