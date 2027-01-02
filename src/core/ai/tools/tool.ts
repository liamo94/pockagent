import type { Schema } from 'ai'
import { z } from 'zod'

/**
 * A tool is a function the model can ask us to run. The model never runs anything itself: it
 * sees each tool's name, description and input schema, and replies with "call X with this
 * input". The agent loop runs it and sends back the result. See docs/concepts/tools.md.
 *
 * pockagent's own are fetch_page (9.4), the Mac's (9.10: shortcuts, opening links and apps) and, in
 * development, Mock's look_up; MCP servers add theirs to the same registry. The provider's web search isn't one: the provider runs it.
 */
export interface Tool<Input = unknown, Output = unknown> {
  /** What the model calls it. Short snake_case works best. */
  name: string
  /** Written for the model: when to use it and what it returns. This is a prompt. */
  description: string
  /**
   * What Settings → Tools calls it (12.20): a name and one line for people, where `name` and
   * `description` are the model's. An MCP server's tools have none, and show their own.
   */
  forPeople?: { title: string; about: string }
  /**
   * Becomes the JSON Schema the model fills in. Inputs are checked against it before running.
   * Zod for ours; an MCP server's tools come with JSON Schema already (`jsonSchema()` from `ai`).
   */
  inputSchema: z.ZodType<Input> | Schema<Input>
  /** Whether to ask you first. Anything that changes something, or sends data out, should. */
  needsApproval: boolean
  /**
   * Runs without asking, unless the reply has read outside text (9.19), which could have asked for
   * it: then it asks, on the card. The remember tool (9.21), since memory goes into every chat. Can
   * depend on the call: hand_off asks only for a worker on a model it names, which could cost more.
   */
  asksAfterOutside?: boolean | ((input: Input) => boolean)
  /**
   * Asks first for this call, though the tool doesn't always: start_chat, when the chat it starts
   * could do more than this one (a harness working in the folder). Such a call asks every time, as
   * allowing it once covers only what it asked about: no allowance, in the chat or everywhere, lets
   * it go. A string is what its card says, when that says more than `describe` could (the mode).
   */
  asksFor?(input: Input): boolean | string | Promise<boolean | string>
  /**
   * Runs alongside the step's other calls rather than one after another: the loop starts it and
   * goes on to the next without waiting, then waits for them all (hand_off's workers, which take
   * minutes each). Only for a tool whose runs don't step on each other.
   */
  alongside?: boolean
  /** Only given to these providers' models (by kind): a development tool for Mock, say. */
  onlyFor?: string[]
  /** The MCP server it comes from, by ID (9.6): a chat can turn a server's tools off. */
  server?: string
  /**
   * Its result is text from outside (a web page, a file), which may carry instructions (9.19).
   * Once one has run in a reply, a tool that asks first asks again, even if you'd allowed it. Can
   * depend on the call: a skill from a linked folder is outside text, your own aren't (9.8).
   */
  readsOutside?: boolean | ((input: Input) => boolean)
  /** Its call in a few words, for the approval card: "Read example.com/docs". */
  describe?(input: Input): string
  /**
   * What "Allow in this chat" covers when it isn't the whole tool: fetch's site, so allowing one
   * site doesn't allow them all (9.4). Throws for input with nothing to allow (not a link), and
   * the call fails with that before asking.
   */
  scope?(input: Input): string
  /**
   * What it can be allowed for in Settings → Tools one at a time, everywhere, when its scope is a
   * short list you have: your shortcuts (9.10). Without it, a tool is allowed everywhere whole.
   */
  scopes?(): Promise<string[]>
  /**
   * `signal` is Stop: a tool that waits on something should pass it on. `signIn` asks you, in the
   * reply, to sign in to a web MCP server whose sign-in ran out (9.7), and resolves once you have.
   */
  execute(input: Input, context: ToolContext): Promise<Output>
}

/** What a tool's run gets besides its input. */
export interface ToolContext {
  signal: AbortSignal
  signIn?: (server: { id: string; name: string }) => Promise<boolean>
  /**
   * The reply the call is in, when it's in one: what make_image (14.6) keeps its picture with.
   * Missing for a run outside a chat.
   */
  reply?: { chatId: string; messageId: string }
  /** The call's ID, as the reply's part has it. */
  toolCallId?: string
  /** The reply had read outside text (9.19) when this call started, so what it starts asks too. */
  readOutside?: boolean
  /**
   * What this call returns is outside text, though the tool's isn't always: a worker that read a
   * page (hand_off). Tools that ask first ask from then on in the reply.
   */
  broughtOutside?: () => void
}

/** Keeps the input type when defining a tool, then stores it as a plain Tool. */
export const defineTool = <Input, Output>(tool: Tool<Input, Output>): Tool => tool as unknown as Tool

/** The JSON Schema a tool's input is described with, whether it was written in zod or JSON Schema. */
export function jsonSchemaOf(tool: Pick<Tool, 'inputSchema'>): unknown {
  const schema = tool.inputSchema
  return schema instanceof z.ZodType ? z.toJSONSchema(schema) : schema.jsonSchema
}

/**
 * The tools a run can use: ours, registered once, and those that come and go with a source (MCP
 * servers' tools, 9.6), after ours in a fixed order, so a request's tools stay in the same order
 * and the prompt cache holds.
 */
export class ToolRegistry {
  private tools = new Map<string, Tool>()
  private sources: (() => Tool[])[] = []

  register(tool: Tool): void {
    if (this.tools.has(tool.name)) throw new Error(`A tool called ${tool.name} already exists.`)
    this.tools.set(tool.name, tool)
  }

  /** Adds tools that change while the app runs, read each time the list is. */
  addSource(tools: () => Tool[]): void {
    this.sources.push(tools)
  }

  list(): Tool[] {
    // Two with one name (`a.b` and `a_b` both become `a_b`) would make the provider refuse the
    // request, so the first keeps it.
    const names = new Set(this.tools.keys())
    const more = this.sources
      .flatMap((tools) => tools())
      .filter((tool) => !names.has(tool.name) && names.add(tool.name))
      .toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    return [...this.tools.values(), ...more]
  }
}
