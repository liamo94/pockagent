import type { Message, ToolState } from './types'

/** How a reply ended before all its tools ran (12.23): you stopped it, the app quit, or it failed. */
export type ReplyEnding = 'stopped' | 'quit' | 'slept' | 'failed'

/** How `message` ended, if that could have left a tool call unrun. A finished reply's ran. */
export function replyEnding(message: Pick<Message, 'status' | 'finishReason'>): ReplyEnding | null {
  if (message.status === 'error') return 'failed'
  if (message.status !== 'stopped') return null
  // Replies left streaming when pockagent quit are stopped at the next start, as interrupted.
  return message.finishReason === 'interrupted' ? 'quit' : message.finishReason === 'slept' ? 'slept' : 'stopped'
}

const WHEN: Record<ReplyEnding, string> = {
  stopped: 'you stopped the reply',
  quit: 'pockagent quit',
  slept: 'your Mac went to sleep',
  failed: 'the reply failed',
}

/**
 * Why a tool call didn't run, or didn't finish, in a sentence: shown under its row, which only says
 * "Didn’t run" or "Interrupted". Null for one that finished, or a reply that didn't end early.
 */
export function whyNotRun(state: ToolState, ending: ReplyEnding | null): string | null {
  if (!ending) return null
  const when = WHEN[ending]
  switch (state) {
    case 'queued':
      return `It was next when ${when}, so it never ran.`
    case 'awaiting-approval':
      return `It was waiting for your yes when ${when}.`
    case 'running':
      return `It was running when ${when}, so it may have done only part of its work.`
    default:
      return null
  }
}
