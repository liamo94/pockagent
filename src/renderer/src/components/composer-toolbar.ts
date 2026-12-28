/**
 * The composer's row of controls (Liam, 28 Dec: "10/10 for cleanness"): every button one height
 * and shape, every icon one size and one grey, so none looks heavier than the rest. Something on
 * or picked by you (the hammer, MCP servers, a mode you chose) is a soft filled pill, not a
 * brighter icon.
 */
const BASE =
  'flex h-control-sm shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:bg-pressed disabled:pointer-events-none'

/** A button that's only an icon: the paperclip, hammer, globe, plug, eye and mic. */
export const TOOLBAR_ICON = `${BASE} w-control-sm`

/** A button with words: the model, the mode, a persona. */
export const TOOLBAR_CHIP = `${BASE} min-w-0 gap-1.5 px-2 text-sm whitespace-nowrap`

/** On, or picked by you rather than the default. */
export const TOOLBAR_ON = 'bg-muted text-foreground'

/** Every icon in the row. */
export const TOOLBAR_GLYPH = 'size-4 shrink-0'
