import { fitsSchema, parseReply } from '@shared/structured'
import type { ReplyFormat } from '@shared/types'
import type { ModelContext } from '../context/build-context'
import { PROMPTS } from '../prompts'

/**
 * Structured output, the runner's side. Most providers can hold a model to a schema: the request
 * carries it, and the provider only lets the model write JSON that fits (AgentRun.output). Where it
 * can't (Claude Code), the schema goes in the instructions instead, and the reply is checked after.
 * Either way the reply is checked, and saved with whether it fits. See docs/concepts/structured-output.md.
 */

/** The context with the schema asked for in words, at the end of the system prompt. */
export function askForFormat(context: ModelContext, format: ReplyFormat): ModelContext {
  const asked = `${PROMPTS.structured}\n\n<schema name="${format.name.replace(/"/g, '&quot;')}">\n${JSON.stringify(format.schema, null, 2)}\n</schema>`
  return { ...context, instructions: [context.instructions, asked].filter(Boolean).join('\n\n') }
}

/** The format as a finished reply saves it: with whether the reply fits. */
export function checked(format: ReplyFormat, text: string): ReplyFormat {
  const value = parseReply(text)
  const { name, schema, action } = format
  return { name, schema, ...(action && { action }), fits: value !== undefined && fitsSchema(value, schema) }
}
