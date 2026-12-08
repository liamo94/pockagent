import type { ProviderDefinition } from '../definition'
import { anthropic } from './anthropic'
import { claudeCode } from './claude-code'
import { gemini } from './gemini'
import { mock } from './mock'
import { openai } from './openai'
import { openrouter } from './openrouter'

/** Every provider pockagent knows, in the order Settings shows them. */
export const PROVIDERS: ProviderDefinition[] = [anthropic, openai, gemini, openrouter, claudeCode]

/** Added after PROVIDERS in dev builds only. */
export const DEV_PROVIDERS: ProviderDefinition[] = [mock]
