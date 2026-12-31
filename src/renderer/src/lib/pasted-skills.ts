/**
 * `$name`s that came into a draft as text you didn't type: pasted, or a saved prompt's
 * `{{clipboard}}`. Sending doesn't load those skills; the composer offers to (SkillsOffer), as
 * pasted `@path`s are shown before they go. Kept apart from the store, which marks its own.
 */
const outside = new Map<string, { pasted: Set<string>; declined: Set<string> }>()

const entry = (to: string | null): { pasted: Set<string>; declined: Set<string> } => {
  const key = to ?? ''
  let found = outside.get(key)
  if (!found) outside.set(key, (found = { pasted: new Set(), declined: new Set() }))
  return found
}

/** Every `$word` in text that came from outside, as a name a skill may have. */
export function markPastedSkills(to: string | null, text: string): void {
  for (const match of text.matchAll(/(?:^|[\s(])\$([\w:.-]+)/g)) entry(to).pasted.add(match[1]!)
}

/** Whether `name` came into the draft from outside, so typing it isn't what put it there. */
export const pastedSkill = (to: string | null, name: string): boolean => entry(to).pasted.has(name)

/** Whether the offer to load `name` was turned down. */
export const declinedSkill = (to: string | null, name: string): boolean => entry(to).declined.has(name)

export const declineSkills = (to: string | null, names: string[]): void =>
  names.forEach((name) => entry(to).declined.add(name))

/** A draft was sent: what it had pasted no longer counts. */
export const forgetPastedSkills = (to: string | null): void => void outside.delete(to ?? '')
