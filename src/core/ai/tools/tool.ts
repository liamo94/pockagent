import type { z } from 'zod'

/**
 * A tool is a function the model can ask us to run. The model never runs anything itself: it
 * sees each tool's name, description and input schema, and replies with "call X with this
 * input". The agent loop runs it and sends back the result. See docs/concepts/tools.md.
 *
 * pockagent's own are fetch_page (9.4) and, in development, Mock's look_up; MCP servers will add
 * theirs to the same registry. The provider's web search isn't one: the provider runs it.
 */
export interface Tool<Input = unknown, Output = unknown> {
  /** What the model calls it. Short snake_case works best. */
  name: string
  /** Written for the model: when to use it and what it returns. This is a prompt. */
  description: string
  /** Becomes the JSON Schema the model fills in. Inputs are checked against it before running. */
  inputSchema: z.ZodType<Input>
  /** Whether to ask you first. Anything that changes something, or sends data out, should. */
  needsApproval: boolean
  /** Only given to these providers' models (by kind): a development tool for Mock, say. */
  onlyFor?: string[]
  /**
   * Its result is text from outside (a web page, a file), which may carry instructions (9.19).
   * Once one has run in a reply, a tool that asks first asks again, even if you'd allowed it.
   */
  readsOutside?: boolean
  /** Its call in a few words, for the approval card: "Read example.com/docs". */
  describe?(input: Input): string
  /**
   * What "Allow in this chat" covers when it isn't the whole tool: fetch's site, so allowing one
   * site doesn't allow them all (9.4). Throws for input with nothing to allow (not a link), and
   * the call fails with that before asking.
   */
  scope?(input: Input): string
  /** `signal` is Stop: a tool that waits on something should pass it on. */
  execute(input: Input, context: { signal: AbortSignal }): Promise<Output>
}

/** Keeps the input type when defining a tool, then stores it as a plain Tool. */
export const defineTool = <Input, Output>(tool: Tool<Input, Output>): Tool => tool as unknown as Tool

/** The tools a run can use. */
export class ToolRegistry {
  private tools = new Map<string, Tool>()

  register(tool: Tool): void {
    if (this.tools.has(tool.name)) throw new Error(`A tool called ${tool.name} already exists.`)
    this.tools.set(tool.name, tool)
  }

  list(): Tool[] {
    return [...this.tools.values()]
  }
}
