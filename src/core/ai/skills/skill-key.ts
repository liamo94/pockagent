/**
 * A key for this launch, on each Codex skill block pockagent writes into a message (build-context's
 * `inlineSkill`): a Codex chat sends only a block with it as Codex's `skill` input, which Codex
 * loads from the path the block names (codex/model.ts). Text from a page, a file, a SKILL.md or a
 * paste can't know it, so it can't have Codex load a skill nobody picked. Codex's model never sees
 * it (the block goes as a skill); another model the chat switched to does, as it does the path.
 */
export const SKILL_KEY = globalThis.crypto.randomUUID().slice(0, 12)
