import type { MessagePart, ToolPart } from './types'

/**
 * Claude Code's hand-offs (step 1 of Agents that hand off work): its Agent tool (Task before
 * 2.1) starts a subagent, a fresh agent loop with a context of its own. The subagent's own calls
 * say which hand-off they ran under (`ToolPart.parent`), and show folded under it.
 */

/** The names Claude Code's hand-off tool has gone by. */
export const HAND_OFF_TOOLS: ReadonlySet<string> = new Set(['Agent', 'Task'])

export const isHandOff = (part: ToolPart): boolean =>
  !!part.harness && (HAND_OFF_TOOLS.has(part.toolName) || part.subagent !== undefined)

/**
 * Which of a reply's tool calls fold under a hand-off in the same reply: `under` has each
 * hand-off's calls in order, by its ID, and `folded` all of them, nested ones too. A call whose
 * hand-off isn't in the reply (a reply saved before, or one it carried on) stays where it is, as
 * does one `keepOut` says shows on its own (a card waiting for you, a chip).
 */
export function handOffTree(
  parts: MessagePart[],
  keepOut: (part: ToolPart) => boolean = () => false,
): { under: Map<string, number[]>; folded: Set<number> } {
  const handOffs = new Set(parts.flatMap((p) => (p.type === 'tool' && isHandOff(p) ? [p.toolCallId] : [])))
  const under = new Map<string, number[]>()
  const folded = new Set<number>()
  parts.forEach((part, i) => {
    if (part.type !== 'tool' || !part.parent || part.parent === part.toolCallId) return
    if (!handOffs.has(part.parent) || keepOut(part)) return
    under.set(part.parent, [...(under.get(part.parent) ?? []), i])
    folded.add(i)
  })
  return { under, folded }
}

/** "Sonnet 5.5" for `claude-sonnet-5-5`, "Haiku 4.5" for `claude-haiku-4-5-20251001`; else as it is. */
export function subagentModelName(id: string): string {
  const match = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id)
  if (!match) return id
  const [, family, major, minor] = match
  return `${family!.charAt(0).toUpperCase()}${family!.slice(1)} ${major}${minor ? `.${minor}` : ''}`
}
