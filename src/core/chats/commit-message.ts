import { generateText } from 'ai'
import { sameModel } from '@shared/model-ref'
import { pickSmallModel } from '@shared/model-picks'
import { leastThinking, roomFor } from '@shared/reasoning'
import type { Chat } from '@shared/types'
import type { ProviderRegistry } from '../ai/models/registry'
import { PROMPTS } from '../ai/prompts'

/** A subject line and a short paragraph. */
const MESSAGE_TOKENS = 200

/** The most of a reply's diff sent, in characters: enough to say what changed. */
export const DIFF_SENT = 16_000

/**
 * Writes a commit message for what a reply changed, for Commit on its Changed row: a small model,
 * as for titles, reads what you asked and the diff. You can edit it before committing.
 */
export async function writeCommitMessage(
  providers: Pick<ProviderRegistry, 'languageModel' | 'models' | 'listedModels'>,
  chat: Chat,
  asked: string,
  diff: string,
): Promise<string> {
  const small = pickSmallModel(await providers.listedModels(), chat.model)
  const reasoning = leastThinking((await providers.models()).find((m) => sameModel(m, small)))
  const cut = diff.length > DIFF_SENT ? `${diff.slice(0, DIFF_SENT)}\n[…the rest of the diff left out]` : diff
  const { text } = await generateText({
    model: await providers.languageModel(small, { kind: 'commit-message', chatId: chat.id }),
    instructions: PROMPTS.commitMessage,
    reasoning,
    prompt: `What the user asked for:\n${asked.slice(0, 2000)}\n\nThe changes:\n${cut}`,
    maxOutputTokens: roomFor(MESSAGE_TOKENS, reasoning),
  })
  return text
    .trim()
    .replace(/^```\w*\n?|\n?```$/g, '')
    .trim()
}
