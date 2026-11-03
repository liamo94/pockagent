/**
 * Every prompt pockagent writes itself, as plain files so they're easy to read and compare.
 * (Your custom instructions come from Settings, not from here.) See docs/concepts/prompts.md.
 */
import title from './title.md?raw'

export const PROMPTS = {
  /** Sent to a small, cheap model after the first reply, to name the chat. */
  title: title.trim(),
}
