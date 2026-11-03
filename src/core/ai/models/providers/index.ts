import type { ProviderDefinition } from '../definition'
import { anthropic } from './anthropic'
import { claudeCode } from './claude-code'
import { openai } from './openai'

/** Every provider pockagent knows, in the order Settings shows them. */
export const PROVIDERS: ProviderDefinition[] = [anthropic, openai, claudeCode]
