/**
 * Every prompt pockagent writes itself, as plain files so they're easy to read and compare.
 * (Your custom instructions come from Settings, not from here.) See docs/concepts/prompts.md.
 */
import continueReply from './continue.md?raw'
import summary from './summary.md?raw'
import title from './title.md?raw'

export const PROMPTS = {
  /** Sent to a small, cheap model after the first reply, to name the chat. */
  title: title.trim(),
  /** Sent after a reply that hit the output limit, as if you'd asked it to go on. */
  continue: continueReply.trim(),
  /** Sent to a small, cheap model with a run of messages, to sum them up. */
  summary: summary.trim(),
}
