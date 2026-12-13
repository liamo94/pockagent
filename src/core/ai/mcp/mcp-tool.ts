import { jsonSchema } from 'ai'
import { mcpToolName } from '@shared/mcp'
import type { Tool } from '../tools/tool'
import { McpError, type McpCallResult, type McpToolDefinition } from './client'
import { NEEDS_SIGN_IN } from './http'

/**
 * An MCP server's tool as one of ours (9.6). To the agent loop it's like any other: the model
 * sees its name, description and schema, and `execute` passes the call on to the server. It asks
 * first, since a server can do anything, and what it returns is outside text (9.19).
 */

/** The most of a result sent to the model; past it the rest is cut, so one call can't fill the chat. */
export const MAX_RESULT_CHARS = 50_000

export function mcpTool(
  server: { id: string; name: string },
  definition: McpToolDefinition,
  call: (name: string, args: unknown, signal: AbortSignal) => Promise<McpCallResult>,
): Tool {
  const label = definition.title || definition.name
  return {
    name: mcpToolName(server.id, definition.name),
    description: definition.description?.trim() || `${label}, from the MCP server “${server.name}”.`,
    // A schema the server wrote; providers want an object at the top.
    inputSchema: jsonSchema({ type: 'object', ...definition.inputSchema } as Parameters<typeof jsonSchema>[0]),
    needsApproval: true,
    readsOutside: true,
    server: server.id,
    describe: () => `Use ${label} from ${server.name}`,
    execute: async (input, { signal, signIn }) => {
      try {
        return resultText(await call(definition.name, input, signal))
      } catch (error) {
        // A web server whose sign-in ran out (9.7): the reply asks you to sign in, then tries again.
        if (!(error instanceof McpError && error.code === NEEDS_SIGN_IN)) throw error
        if (!(await signIn?.({ id: server.id, name: server.name }))) {
          throw new Error(`You aren’t signed in to ${server.name}, so it didn’t run.`, { cause: error })
        }
        return resultText(await call(definition.name, input, signal))
      }
    },
  }
}

/**
 * What the model is sent for a result: its text, a note in place of what can't go as text yet
 * (images, audio), and the structured result when there's no text. A result that says the tool
 * failed (`isError`) throws, so the call shows as failed and the model is told why.
 */
export function resultText(result: McpCallResult): string {
  const pieces = (result.content ?? []).map((item) => {
    switch (item.type) {
      case 'text':
        return item.text
      case 'image':
      case 'audio':
        return `[The tool returned ${item.type === 'image' ? 'an image' : 'audio'} (${item.mimeType}), which pockagent doesn’t pass on from tools yet.]`
      case 'resource':
        return item.resource.text !== undefined
          ? `<resource uri="${item.resource.uri}">\n${item.resource.text}\n</resource>`
          : `[A file at ${item.resource.uri} (${item.resource.mimeType ?? 'binary'}), not passed on.]`
      case 'resource_link':
        return `[Link: ${item.uri}${item.name ? ` (${item.name})` : ''}]`
      default:
        return ''
    }
  })
  let text = pieces.filter(Boolean).join('\n\n')
  if (!text && result.structuredContent !== undefined) text = JSON.stringify(result.structuredContent, null, 2)
  if (result.isError) throw new Error(text || 'The tool said it failed.')
  if (text.length > MAX_RESULT_CHARS) {
    const left = text.length - MAX_RESULT_CHARS
    text = `${text.slice(0, MAX_RESULT_CHARS)}\n[${left.toLocaleString('en-US')} more characters left out: too long for one result.]`
  }
  return text || '(It returned nothing.)'
}
