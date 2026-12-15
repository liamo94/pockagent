import type { ProviderDefinition } from '../definition'
import { anthropic } from './anthropic'
import { appleIntelligence } from './apple'
import { claudeCode } from './claude-code'
import { codex } from './codex'
import { gemini } from './gemini'
import { lmStudio } from './lm-studio'
import { mock, mockApi } from './mock'
import { ollama } from './ollama'
import { openai } from './openai'
import { openrouter } from './openrouter'
import { xai } from './xai'

/**
 * Every provider pockagent knows, in the order Settings shows them. `helper`: where pockagent's
 * Swift helper is (native/helper), which runs Apple Intelligence.
 */
export const providers = ({ helper }: { helper: string }): ProviderDefinition[] => [
  anthropic,
  openai,
  gemini,
  xai,
  openrouter,
  claudeCode,
  codex,
  ollama,
  lmStudio,
  appleIntelligence(helper),
]

/** Added after PROVIDERS in dev builds only. */
export const DEV_PROVIDERS: ProviderDefinition[] = [mock, mockApi]
