/**
 * Back and forward through the chats you've opened (11.9), like a browser's history. Each stop is
 * a chat's ID, or null for a new chat. It lasts for the session.
 */
export interface ChatHistory {
  stops: (string | null)[]
  /** The stop on screen. */
  at: number
  /** The stop on screen came from ⌃Tab or ⌥⌘↑/↓, so the next of those replaces it: a run is one stop. */
  stepping: boolean
}

export const NO_HISTORY: ChatHistory = { stops: [], at: -1, stepping: false }

/** How many stops it keeps, oldest dropped first. */
const MOST_STOPS = 100

/**
 * Opening `to` from `from`: a new stop after the one on screen, dropping any you'd gone back past,
 * as a browser does. `stepping` for ⌃Tab and ⌥⌘↑/↓, whose run counts as one stop.
 */
export function visit(history: ChatHistory, from: string | null, to: string | null, stepping = false): ChatHistory {
  // The first chat you open after launch has the one you started on to go back to.
  const h = history.stops.length > 0 ? history : { stops: [from], at: 0, stepping: false }
  if (h.stops[h.at] === to) return { ...h, stepping }
  const stops = h.stops.slice(0, h.at + 1)
  if (stepping && h.stepping) stops[stops.length - 1] = to
  else stops.push(to)
  // A run that comes back to where it started is no stop at all, and the next step starts afresh.
  const back = stops.length > 1 && stops.at(-2) === to
  if (back) stops.pop()
  const kept = stops.slice(-MOST_STOPS)
  return { stops: kept, at: kept.length - 1, stepping: stepping && !back }
}

/**
 * Where Back (`step` -1) or Forward (1) goes: the nearest stop that way that's still there (a
 * deleted chat is passed over) and isn't the chat on screen. Null if there's none.
 */
export function stepHistory(
  history: ChatHistory,
  step: 1 | -1,
  exists: (chatId: string) => boolean,
): { history: ChatHistory; chatId: string | null } | null {
  const current = history.stops[history.at]
  for (let i = history.at + step; i >= 0 && i < history.stops.length; i += step) {
    const stop = history.stops[i]!
    if (stop !== current && (stop === null || exists(stop))) {
      return { history: { ...history, at: i, stepping: false }, chatId: stop }
    }
  }
  return null
}

/** A new chat you sent a message in became `chatId`: its stop is that chat now. */
export function chatCreated(history: ChatHistory, chatId: string): ChatHistory {
  if (history.at === -1 || history.stops[history.at] !== null) return history
  const stops = [...history.stops]
  stops[history.at] = chatId
  return { ...history, stops }
}
