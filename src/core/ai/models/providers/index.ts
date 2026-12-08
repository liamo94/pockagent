import type { ProviderDefinition } from '../definition'
import { anthropic } from './anthropic'
import { apple } from './apple'
import { claudeCode } from './claude-code'
import { gemini } from './gemini'
import { lmStudio } from './lm-studio'
import { mock } from './mock'
import { ollama } from './ollama'
import { openai } from './openai'
import { openrouter } from './openrouter'

/** Every provider pockagent knows, in the order Settings shows them. */
export const PROVIDERS: ProviderDefinition[] = [
  anthropic,
  openai,
  gemini,
  openrouter,
  claudeCode,
  ollama,
  lmStudio,
  apple,
]

/** Added after PROVIDERS in dev builds only. */
export const DEV_PROVIDERS: ProviderDefinition[] = [mock]
