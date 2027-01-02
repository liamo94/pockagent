import { setTimeout as sleep } from 'node:timers/promises'
import { deflateSync } from 'node:zlib'
import { APICallError } from 'ai'
import type {
  EmbeddingModelV4,
  EmbeddingModelV4CallOptions,
  ImageModelV4,
  ImageModelV4CallOptions,
  SpeechModelV4,
  TranscriptionModelV4,
  TranscriptionModelV4Result,
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Content,
  LanguageModelV4FinishReason,
  LanguageModelV4Prompt,
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from '@ai-sdk/provider'
import { NEEDS_HARNESS_MARKER } from '@shared/needs-harness'
import { LINK_PROJECT_START } from '@shared/link-project'
import type { ModelLimits } from '@shared/types'
import { roomToSend } from '../context/context-window'
import { words as searchWords } from '../context/retrieval'
import { PROMPTS } from '../prompts'

/**
 * A fake model for trying the app without a key or a bill. The first word of your message picks
 * a scenario: "slow" streams for a while, "429" fails the way a rate-limited provider does, and
 * anything else gets a short reply that lists the scenarios. Errors use Anthropic's real status
 * codes and bodies, so the code that reads them can be tried here before it meets the real thing.
 */

interface Scenario {
  about: string
  /** Waits between words, in ms. */
  pace?: number
  /** Waits this long before anything arrives, in ms, as a busy provider does. */
  start?: number
  reasoning?: string
  /** Thinks this long first, in ms, without saying what, as OpenAI's models do. */
  hiddenThought?: number
  text?: string
  /** Stop partway through `text`, the way a reply that hits the output limit does. */
  cutOff?: boolean
  /** Lose the connection partway through `text`. */
  drop?: boolean
  /** With `cutOff`, the first Continue loses the connection partway through the rest. */
  continueDrops?: boolean
  /** Fail before any words arrive, as an HTTP error. */
  status?: number
  body?: string
  headers?: Record<string, string>
  /** Fail only this many times, then play `text`. Counts calls to the same MockModel. */
  failures?: number
  /** After `text`, ask for this tool (core/ai/tools/mock-tool.ts), when the request offers it. */
  toolCall?: { toolName: string; input: Record<string, unknown> }
  /** More calls in the same step, after `toolCall`: several hand_offs at once. */
  alsoCalls?: { toolName: string; input: Record<string, unknown> }[]
  /** Before `text`, search the web on Mock's side, as a provider's server tool does (9.4). */
  search?: string
}

/** What Mock's search "finds" (providers/mock.ts). */
const SEARCH_RESULTS = [
  { url: 'https://example.com/guide', title: 'A guide on example.com' },
  { url: 'https://example.org/notes', title: 'Notes on example.org' },
]

const errorBody = (type: string, message: string): string => JSON.stringify({ type: 'error', error: { type, message } })

const LONG_REPLY = `## A longer reply

Something to scroll through, with most of what Markdown can do.

### A list

- The first point, which runs long enough to wrap onto a second line in the small window.
- A second point with \`inline code\` and **bold** and *italic* text.
- A third, with a [link](https://example.com).

### Some code

\`\`\`ts
export function greet(name: string): string {
  // A comment long enough to run past the edge of the small window, for trying out Wrap on code blocks.
  return \`Hello, \${name}!\`
}
\`\`\`

### A table

| Scenario | What it does |
| -------- | ------------ |
| slow     | Streams for about 20 seconds |
| 429      | Fails like a rate limit |
| cut-off  | Stops partway through |

> A quote, to finish.

${'More text so the reply is long enough to scroll. '.repeat(12).trim()}`

const TABLES_REPLY = `Here are some made-up models to compare:

| Model | Context | Input $/M | Output $/M | Good at | Docs |
| :---- | ------: | --------: | ---------: | :------ | :--- |
| Small | 32K | 0.25 | 1.25 | Quick answers, tidying text, and anything where speed matters more than depth | https://example.com/docs/models/small-model-overview |
| Medium | 200K | 3.00 | 15.00 | Writing and code, with \`tools\` | https://example.com/docs/models/medium |
| **Large** | 1M | 15.00 | 75.00 | Long documents, hard problems, planning several steps ahead | https://example.com/docs/models/large |

And a small one that fits:

| Key | Does |
| --- | ---- |
| ⌘K | Commands |
| ⌘F | Find |
`

const LINKS_REPLY = `Links of every kind, to hover and click:

- A plain one: [the docs](https://example.com/docs/getting-started), and one written out: https://example.com/a/very/long/path/that/goes/on/and/on?with=a&query=string
- In inline code, as models often write one: \`https://pockagent.com/\`
- A site named without https://, as models write one from memory: pricecharting.com, gametdb.com/PS3 (but not README.md or Safari.app)
- Text that names another site: [paypal.com](https://paypa1-login.example/verify)
- A user name before an @: [Google](https://google.com@evil.example/login)
- Look-alike letters: [Apple ID](https://\u0430pple.com/id)
- Email: [help@example.com](mailto:help@example.com), and one that isn't who it says: [help@bank.com](mailto:attacker@evil.example)
- Another app: [open in VS Code](vscode://file/tmp/notes.md), and a file: [notes](file:///tmp/notes.md)
- Code, which opens in your editor at its line: [app.ts:42](src/app.ts:42), \`src/main/index.ts:12\`, [a full path](/tmp/notes.md:3) and [GitHub's way](src/app.ts#L7)
- A script, which never opens: [click me](javascript:alert(1))
`

const MATHS_REPLY =
  String.raw`Maths written every way models write it.

Inline with dollars: the area is $A = \pi r^2$, and with brackets: \(e^{i\pi} + 1 = 0\).

Display maths with dollars:

$$
\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}
$$

And with brackets:

\[
\sum_{n=1}^{\infty} \frac{1}{n^2} = \frac{\pi^2}{6}
\]

With the dollars hugging it:

$$\begin{aligned}
(a + b)^2 &= a^2 + 2ab + b^2 \\
(a - b)^2 &= a^2 - 2ab + b^2
\end{aligned}$$

A wide one, to scroll: $$\left( \sum_{k=1}^{n} a_k b_k \right)^2 \le \left( \sum_{k=1}^{n} a_k^2 \right) \left( \sum_{k=1}^{n} b_k^2 \right) \quad \text{for all real } a_k, b_k$$

Prices stay as they are: it costs $5 and $10, or $5/$6 each.

Broken maths shows its source: $\frac{1}{$.

` + '```math\n\\nabla \\cdot \\mathbf{E} = \\frac{\\rho}{\\varepsilon_0}\n```\n'

/** One made-up module, 10 lines, numbered so the file doesn't repeat itself exactly. */
const codeSection = (i: number): string => `/** Loads item ${i} and caches it for a minute. */
export async function loadItem${i}(id: string, cache: Map<string, Item>): Promise<Item> {
  const cached = cache.get(\`item-${i}-\${id}\`)
  if (cached && Date.now() - cached.at < 60_000) return cached
  const response = await fetch(\`/api/items/${i}/\${encodeURIComponent(id)}\`, { headers: { accept: 'application/json' } })
  if (!response.ok) throw new Error(\`Item ${i} failed: \${response.status}\`)
  const item = { ...((await response.json()) as Omit<Item, 'at'>), at: Date.now() }
  cache.set(\`item-${i}-\${id}\`, item)
  return item
}
`

/** A 500-line file in one code block: one block, so it's parsed and highlighted again as it grows. */
const CODE_REPLY = `Here's the whole file:

\`\`\`ts
interface Item {
  id: string
  name: string
  at: number
}

${Array.from({ length: 45 }, (_, i) => codeSection(i + 1)).join('\n')}\`\`\`

That's all 500 lines.`

const MERMAID_REPLY = `A flowchart:

\`\`\`mermaid
flowchart LR
  You[You ask] --> Context[buildContext]
  Context --> Model{Model}
  Model -->|text| Reply[Reply streams in]
  Model -->|tool call| Tools[Run the tool]
  Tools --> Model
\`\`\`

A sequence diagram:

\`\`\`mermaid
sequenceDiagram
  participant UI
  participant Main
  participant Model
  UI->>Main: messages.send
  Main->>Model: request
  Model-->>Main: streamed parts
  Main-->>UI: message-delta, once a frame
\`\`\`

One too wide for the window, to enlarge:

\`\`\`mermaid
flowchart LR
  A[Read the request] --> B[Find the files] --> C[Plan the change] --> D[Write the code] --> E[Run the tests] --> F[Fix what failed] --> G[Write the summary] --> H[Open the pull request]
\`\`\`

And one that doesn't parse:

\`\`\`mermaid
flowchart LR
  A -->
\`\`\`
`

const HTML_REPLY = `A page with a script, a link out and a picture from the web:

\`\`\`html
<!doctype html>
<html>
<head>
  <style>
    body { font-family: -apple-system, sans-serif; margin: 16px; }
    button { font-size: 15px; padding: 6px 12px; }
  </style>
</head>
<body>
  <h1>Counter</h1>
  <p>Clicked <span id="count">0</span> times.</p>
  <button id="add">Add one</button>
  <p><a id="away" href="https://example.com">A link out, which opens in your browser</a></p>
  <img id="remote" alt="A picture from the web" src="https://example.com/picture.png" width="80" height="40">
  <script>
    let count = 0
    document.getElementById('add').onclick = () => {
      document.getElementById('count').textContent = ++count
    }
  </script>
</body>
</html>
\`\`\`

An SVG:

\`\`\`svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60" width="240" height="120">
  <rect x="4" y="4" width="112" height="52" rx="10" fill="#33c799" />
  <text x="60" y="36" font-size="16" text-anchor="middle" fill="#0a1914">pockagent</text>
</svg>
\`\`\`

And a fragment, which starts as code:

\`\`\`html
<button class="primary" type="button">Save changes</button>
\`\`\`
`

/** A small picture written into the reply itself, as an SVG `data:` address. */
const INLINE_IMAGE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="80"><rect width="160" height="80" rx="12" fill="#33c799"/><circle cx="50" cy="40" r="18" fill="#0a1914"/><circle cx="110" cy="40" r="18" fill="#0a1914"/></svg>',
)}`

const IMAGES_REPLY = `An image written into the reply, which shows straight away:

![Mangle's eyes](${INLINE_IMAGE})

One from the web, which waits until you load it:

![A photo of a cat](https://images.example.com/photos/cat.jpg)

And a file on your Mac, which never loads: ![Your hosts file](file:///etc/hosts.png)
`

/** Long enough for re-rendering the whole reply on every word to show. */
const HUGE_REPLY = Array.from({ length: 10 }, (_, i) =>
  LONG_REPLY.replace('## A longer reply', `## Part ${i + 1}`),
).join('\n\n')

export const SCENARIOS: Record<string, Scenario> = {
  tool: {
    about: 'asks to use a tool (Mock’s own, which asks you first), then says what came back',
    text: 'I’ll look that up. ',
    toolCall: { toolName: 'look_up', input: { word: 'mangle' } },
  },
  search: {
    about: 'searches the web on its side, like a provider’s own search, then answers with sources',
    text: 'Two sites agree on it: the guide on example.com and the notes on example.org.',
    search: 'what the guide says',
  },
  fetch: {
    about: 'reads a page with pockagent’s fetch tool (which asks per site); add a link after the word',
    text: 'I’ll read that page. ',
    toolCall: { toolName: 'fetch_page', input: { url: 'https://example.com/' } },
  },
  skill: {
    about: 'loads a skill with the skill tool: add its name, like “skill how”',
    text: 'I’ll load that skill. ',
    toolCall: { toolName: 'skill', input: { name: 'how' } },
  },
  mcp: {
    about: 'uses an MCP server’s tool: add its name and JSON input, like “mcp echo {"text":"hi"}”',
    text: 'I’ll use that tool. ',
    toolCall: { toolName: 'mcp__', input: {} },
  },
  'open-link': {
    about: 'opens a link in your browser with the open_link tool (which asks per site); add a link after the word',
    text: 'I’ll open that for you. ',
    toolCall: { toolName: 'open_link', input: { url: 'https://example.com/' } },
  },
  'run-code': {
    about:
      'works out a sum with the run_code tool, in JavaScript in its sandbox; add "python" for Python (9.11), or "loop" for a run that never ends, to try Stop',
    text: 'Let me work that out. ',
    toolCall: { toolName: 'run_code', input: { language: 'javascript', code: 'console.log(6 * 7)' } },
  },
  'remember-tool': {
    about: 'saves the rest of your message to memory with the remember tool, which shows as a chip with Undo (9.21)',
    text: 'I’ll keep that in mind. ',
    toolCall: { toolName: 'remember', input: { fact: 'Likes examples' } },
  },
  picture: {
    about: 'makes a picture of the rest of your message with make_image (14.6); add “fail” to see one refused',
    text: 'I’ll make that. ',
    toolCall: { toolName: 'make_image', input: { prompt: 'A small red fox in the snow' } },
  },
  change: {
    about: 'changes the latest picture in the chat as the rest of your message says, with make_image (14.7)',
    text: 'I’ll change it. ',
    toolCall: { toolName: 'make_image', input: { prompt: 'Make it bluer' } },
  },
  'new-thread': {
    about: 'carries this chat on in a new one, in the background, with start_chat',
    text: 'I’ll carry this on in a new chat. ',
    toolCall: { toolName: 'start_chat', input: { message: 'tables', title: 'Carried on' } },
  },
  'hand-off': {
    about:
      'hands three pieces of work to workers at once with hand_off: one uses Mock’s tool, which asks you here; each shows as a row',
    text: 'I’ll hand these off. ',
    toolCall: {
      toolName: 'hand_off',
      input: { task: 'Look up “mangle”', brief: 'tool Look up what “mangle” means, and say it in a line.' },
    },
    alsoCalls: [
      { toolName: 'hand_off', input: { task: 'Why the sky is blue', brief: 'think Why is the sky blue? Two lines.' } },
      { toolName: 'hand_off', input: { task: 'Compound interest', brief: 'maths The compound interest formula.' } },
    ],
  },
  'done-here': {
    about: 'marks this chat done with mark_chat_done, with Undo',
    text: 'Marking this one done. ',
    toolCall: { toolName: 'mark_chat_done', input: {} },
  },
  'find-chats': {
    about: 'lists your latest chats with find_chats',
    text: 'Let me look through your chats. ',
    toolCall: { toolName: 'find_chats', input: { query: '' } },
  },
  shortcuts: {
    about: 'lists your Apple Shortcuts with list_shortcuts (which doesn’t ask)',
    text: 'Let me see what shortcuts you have. ',
    toolCall: { toolName: 'list_shortcuts', input: {} },
  },
  calendar: {
    about: 'reads today’s events with calendar_events (9.10; Calendar has to be on in Settings → Tools)',
    text: 'Let me look at your calendar. ',
    toolCall: { toolName: 'calendar_events', input: {} },
  },
  reminders: {
    about: 'lists your open reminders with list_reminders (9.10; Reminders has to be on in Settings → Tools)',
    text: 'Let me look at your reminders. ',
    toolCall: { toolName: 'list_reminders', input: {} },
  },
  'search-document': {
    about: 'searches the chat’s long document for the rest of your message with search_document (9.18)',
    text: 'I’ll search the document. ',
    toolCall: { toolName: 'search_document', input: { query: 'notice' } },
  },
  'read-document': {
    about: 'reads the passage numbers after the word with read_document, like “read-document 3 5” (9.18)',
    text: 'I’ll read those passages. ',
    toolCall: { toolName: 'read_document', input: { from: 1 } },
  },
  'search-knowledge': {
    about: 'searches the project’s knowledge folder for the rest of your message with search_knowledge (14.9)',
    text: 'I’ll search the project’s files. ',
    toolCall: { toolName: 'search_knowledge', input: { query: 'notes' } },
  },
  'add-reminder': {
    about: 'adds the rest of your message as a reminder with add_reminder, which asks first (9.10)',
    text: 'I’ll add that. ',
    toolCall: { toolName: 'add_reminder', input: { title: 'pockagent test, delete me' } },
  },
  'needs-harness': {
    about:
      'answers as a chat model asked to change files it can’t (9.17): in a chat with a folder whose model can’t change it, it ends with the marker that shows the Continue in Claude Code note',
    pace: 60,
    text: 'Here’s the change to make: in app.ts, return early when the list is empty.',
  },
  'link-project': {
    about:
      'answers as a model in a chat with no project asked to work on one: it ends with the marker that shows the Link project note, naming the rest of your message (or pockagent)',
    pace: 60,
    text: 'I can’t see that project’s files from this chat.',
  },
  'tool-twice': {
    about: 'uses its tool twice, so the second asks again though you allowed it (its answer is outside text)',
    text: 'I’ll look that up. ',
    toolCall: { toolName: 'look_up', input: { word: 'mangle' } },
  },
  'tool-loop': {
    about: 'keeps using its tool, step after step, to reach the step limit or send it a message between steps',
    text: 'Looking it up. ',
    toolCall: { toolName: 'look_up', input: { word: 'again' } },
  },
  'tool-drop': {
    about: 'uses its tool, then loses the connection, so Retry can pick up after the tool',
    text: 'I’ll look that up. ',
    toolCall: { toolName: 'look_up', input: { word: 'mangle' } },
  },
  slow: {
    about: 'streams for about 20 seconds, for spinners, “N running” and Stop',
    pace: 200,
    text: 'This reply takes its time. '.repeat(20).trim(),
  },
  long: { about: 'a long Markdown reply with code, a table and a list', pace: 10, text: LONG_REPLY },
  maths: {
    about: 'maths written every way models write it, with prices and a broken formula',
    pace: 15,
    text: MATHS_REPLY,
  },
  links: {
    about: 'links of every kind: plain, misleading, email, another app, a file, code, a script',
    text: LINKS_REPLY,
  },
  tables: {
    about: 'a table too wide for the small window, and a small one',
    pace: 10,
    text: TABLES_REPLY,
  },
  huge: {
    about: 'the long reply ten times over, fast, to see what streaming costs',
    pace: 5,
    text: HUGE_REPLY,
  },
  code: {
    about: 'a 500-line code file in one block, to see what a long code block costs while it streams',
    pace: 5,
    text: CODE_REPLY,
  },
  images: {
    about: 'images in a reply: one written into it, one from the web (loads on click), one that never loads',
    text: IMAGES_REPLY,
  },
  html: {
    about: 'HTML and SVG previews: a page with a script, an SVG and a fragment',
    pace: 10,
    text: HTML_REPLY,
  },
  mermaid: {
    about: 'Mermaid diagrams: a flowchart, a sequence diagram, a wide one and a broken one',
    pace: 10,
    text: MERMAID_REPLY,
  },
  think: {
    about: 'thinks first, then answers',
    reasoning: 'The user asked me to think. Let me consider this carefully, one step at a time, before answering.',
    text: 'Done thinking. Here is the answer.',
  },
  'think-slow': {
    about: 'waits 6 seconds before anything, then thinks for a few seconds, a line at a time (12.13)',
    start: 6000,
    pace: 250,
    reasoning:
      '**Reading the question**\nThe user wants to see a slow start.\n\n**Weighing it**\nFirst the wait, then the thinking, line by line.\n\n**Answering**\nNow the words can come.',
    text: 'Done. That was a slow start, then some thinking.',
  },
  'think-hidden': {
    about: 'thinks for 2 seconds without showing the thought, as OpenAI does, then answers',
    hiddenThought: 2000,
    text: 'Done. The thought stayed hidden, so only its time shows.',
  },
  'cut-off': {
    about: 'stops partway through, as if it hit the output limit; Continue finishes it',
    text: 'This reply runs out of room before it can finish the sentence it was halfway through writing.',
    cutOff: true,
  },
  'cut-off-drop': {
    about: 'cut off, and the first Continue slowly loses the connection partway; the next one finishes',
    text:
      'This reply is cut off twice: once by the output limit, and once more when the connection drops ' +
      'during Continue, so you can see the reply keep its text and stay ready to continue.',
    cutOff: true,
    continueDrops: true,
  },
  drop: {
    about: 'loses the connection partway through',
    text: 'This reply starts normally, and then the connection drops before it can',
    drop: true,
  },
  '429': {
    about: 'rate limited, with a retry-after header, so it retries three times and gives up',
    status: 429,
    headers: { 'retry-after': '4' },
    body: errorBody(
      'rate_limit_error',
      'This request would exceed the rate limit for your organization of 50,000 input tokens per minute. ' +
        'For details, refer to: https://docs.claude.com/en/api/rate-limits.',
    ),
  },
  flaky: {
    about: 'overloaded twice, then answers, to watch it retry',
    status: 529,
    body: errorBody('overloaded_error', 'Overloaded'),
    failures: 2,
    text: 'Third time lucky. This reply came through after two retries.',
  },
  '401': {
    about: 'the API key is rejected',
    status: 401,
    body: errorBody('authentication_error', 'invalid x-api-key'),
  },
  '529': { about: 'the provider is overloaded', status: 529, body: errorBody('overloaded_error', 'Overloaded') },
  'too-long': {
    about: 'the prompt is too long for the model',
    status: 400,
    body: errorBody('invalid_request_error', 'prompt is too long: 215332 tokens > 200000 maximum'),
  },
  'no-credit': {
    about: 'the account is out of credit',
    status: 400,
    body: errorBody(
      'invalid_request_error',
      'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.',
    ),
  },
}

/**
 * Each mock model's window. Mock Mini's is tiny so a few long replies fill it, and like a real
 * model it refuses a chat that no longer fits.
 */
export const MOCK_LIMITS: Record<string, ModelLimits> = {
  mock: { context: 200_000, output: 64_000 },
  'mock-mini': { context: 4000, output: 1000 },
}

/** Mock Mini can't see, and like a real model it refuses a request with an image in it. */
const BLIND = new Set(['mock-mini'])

const NO_IMAGES: Scenario = {
  about: 'the model can’t take images',
  status: 400,
  body: errorBody('invalid_request_error', 'This model does not support image input.'),
}

/**
 * An example that fits a schema, so Mock can answer a structured reply (6.11): each field filled
 * in after its name. Mock Mini ignores schemas, like a weak model, so a reply that doesn't fit
 * can be tried too.
 */
export function exampleOf(schema: Record<string, unknown>, key = 'value'): unknown {
  const s = schema as {
    type?: string | string[]
    properties?: Record<string, Record<string, unknown>>
    items?: Record<string, unknown>
    enum?: unknown[]
    anyOf?: Record<string, unknown>[]
    format?: string
  }
  if (s.enum?.length) return s.enum[0]
  if (s.anyOf?.length) return exampleOf(s.anyOf[0]!, key)
  const type = Array.isArray(s.type) ? s.type[0] : s.type
  switch (type) {
    case 'object':
      return Object.fromEntries(
        Object.entries(s.properties ?? {}).map(([name, field]) => [name, exampleOf(field, name)]),
      )
    case 'array':
      return s.items ? [exampleOf(s.items, `${key} 1`), exampleOf(s.items, `${key} 2`)] : []
    case 'number':
      return 42.5
    case 'integer':
      return 3
    case 'boolean':
      return true
    case 'null':
      return null
    default:
      if (s.format === 'date') return '2026-12-08'
      // An event's times as Calendar reads them, so Add to Calendar can be tried (9.22).
      if (/^(start|end)/i.test(key)) return /^start/i.test(key) ? '2026-12-08T13:00' : '2026-12-08T14:00'
      // And a reminder's, so Add to Reminders can be (9.10).
      if (/^due/i.test(key)) return '2026-12-08T09:00'
      return `Example ${key.replace(/[_-]+/g, ' ')}`
  }
}

const hasImage = (prompt: LanguageModelV4Prompt): boolean =>
  prompt.some((m) => m.role === 'user' && m.content.some((p) => p.type === 'file' && p.mediaType.startsWith('image/')))

/** What you typed: a message's last text, after any attachments, which go first (buildContext). */
const textOf = (message: LanguageModelV4Prompt[number] | undefined): string =>
  message?.role === 'user' ? (message.content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).at(-1) ?? '') : ''

const firstWord = (text: string): string => text.trim().split(/\s+/)[0]?.toLowerCase() ?? ''

function defaultReply(message: string, system: string): Scenario {
  const quoted = message.trim().split('\n')[0]?.slice(0, 80)
  const list = Object.entries(SCENARIOS).map(([name, s]) => `- **${name}**: ${s.about}`)
  return {
    about: '',
    text: [
      quoted ? `This is the mock model. You said: “${quoted}”` : 'This is the mock model.',
      // So you can see compaction working: what the model was sent in place of the older messages.
      system.includes(PROMPTS.compacted)
        ? `The start of this chat reached me as a summary: “${system.split('<summary>\n')[1]?.split('\n</summary>')[0]}”`
        : '',
      'Start a message with one of these words to try something:',
      list.join('\n'),
    ]
      .filter(Boolean)
      .join('\n\n'),
  }
}

/** Asked to carry on after a cut-off reply: the rest of the scenario that was cut off. */
function continuation(prompt: LanguageModelV4Prompt): Scenario {
  const reply = prompt.findLast((m) => m.role === 'assistant')
  const said =
    reply?.role === 'assistant' ? reply.content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('') : ''
  const cutOff = Object.values(SCENARIOS).find((s) => s.text?.startsWith(said) && s.text.length > said.length)
  const rest = cutOff?.text?.slice(said.length) ?? ' and that’s the rest of the reply.'
  // Only the first Continue drops, so the next one can finish.
  const first = said === firstCut(cutOff?.text ?? '')
  return cutOff?.continueDrops && first ? { about: '', text: rest, drop: true, pace: 150 } : { about: '', text: rest }
}

/**
 * A summary request gets a made-up summary that says what it was given, so you can see which
 * messages went in: how many, where they started and ended, and whether an earlier summary came too.
 */
function summaryOf(transcript: string): Scenario {
  const turns = [...transcript.matchAll(/^(User|Assistant): (.*)$/gm)]
  const yours = turns.filter((t) => t[1] === 'User')
  const quote = (turn: RegExpMatchArray | undefined) => `“${(turn?.[2] ?? '').slice(0, 60)}”`
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  const replies = turns.length - yours.length
  const sentences = [
    `Mock summary of ${count(yours.length, 'message', 'messages')} from the user and ${count(replies, 'reply', 'replies')}.`,
    transcript.includes('<earlier_summary>') ? 'It builds on an earlier summary.' : '',
    transcript.includes('messages were left out') ? 'Some messages were left out to fit.' : '',
    yours.length ? `The user started with ${quote(yours[0])} and last said ${quote(yours.at(-1))}.` : '',
  ]
  return { about: '', pace: 20, text: sentences.filter(Boolean).join(' ') }
}

/** What to play for this request. Titles get a quick, fixed answer so they never fail or crawl. */
export function pickScenario(prompt: LanguageModelV4Prompt, tools: string[] = []): Scenario {
  const system = prompt.flatMap((m) => (m.role === 'system' ? [m.content] : [])).join('\n')
  const message = textOf(prompt.findLast((m) => m.role === 'user'))
  const last = prompt.at(-1)
  if (last?.role === 'tool') {
    const after = afterTool(last.content)
    // The reply's own words come back with its tool call the first time; a Retry that picks up
    // after the tool (9.2) sends the call alone, and gets through.
    const said = prompt.at(-2)?.role === 'assistant' && JSON.stringify(prompt.at(-2)).includes('"type":"text"')
    if (firstWord(message) === 'tool-drop' && said) return { ...after, drop: true }
    if (firstWord(message) === 'tool-loop') return SCENARIOS['tool-loop']!
    // Once more, with what the first brought back in the request.
    if (firstWord(message) === 'tool-twice' && prompt.filter((m) => m.role === 'tool').length === 1)
      return { about: '', text: 'And one more. ', toolCall: { toolName: 'look_up', input: { word: 'pock' } } }
    return after
  }
  if (message === PROMPTS.continue || message === PROMPTS.carryOn) return continuation(prompt)
  if (system.includes(PROMPTS.summary)) return summaryOf(message)
  if (system.includes(PROMPTS.title)) {
    const word = firstWord(message.replace(/^User:\s*/, ''))
    return { about: '', pace: 0, text: SCENARIOS[word] ? `Mock: ${word}` : 'Mock chat' }
  }
  const scenario = SCENARIOS[firstWord(message)]
  // Like a real model, it marks the reply only when the system prompt asks it to (9.17).
  if (firstWord(message) === 'needs-harness' && system.includes(PROMPTS.needsHarness))
    return { ...scenario!, text: `${scenario!.text}\n\n${NEEDS_HARNESS_MARKER}` }
  // And the link-project marker, only when asked to (a chat with no project), naming the rest of the message.
  if (firstWord(message) === 'link-project' && system.includes(PROMPTS.linkProject)) {
    const name = message.trim().split(/\s+/).slice(1).join(' ') || 'pockagent'
    return { ...scenario!, text: `${scenario!.text}\n\n${LINK_PROJECT_START} ${name}]]` }
  }
  // "mcp echo {"text":"hi"}" calls the MCP tool whose name ends in echo (9.6).
  if (firstWord(message) === 'mcp') return mcpCall(message, tools)
  // Asking for a tool the request didn't offer would fail, so without it Mock just says so.
  if (scenario?.toolCall && !tools.includes(scenario.toolCall.toolName))
    return { about: '', text: 'I’d use a tool for that, but this request gave me none.' }
  if (scenario?.search && !tools.includes('web_search'))
    return { about: '', text: 'I’d search the web for that, but web search is off here.' }
  if (scenario?.search)
    return { ...scenario, search: message.trim().split(/\s+/).slice(1).join(' ') || scenario.search }
  // "skill how" loads that skill (9.8).
  const named = message.trim().split(/\s+/)[1]
  if (scenario?.toolCall?.toolName === 'skill' && named)
    return { ...scenario, toolCall: { toolName: 'skill', input: { name: named } } }
  // "run-code python" runs the sum in Python instead (9.11).
  if (scenario?.toolCall?.toolName === 'run_code' && /\bpython\b/i.test(message))
    return { ...scenario, toolCall: { toolName: 'run_code', input: { language: 'python', code: 'print(6 * 7)' } } }
  // "run-code loop" never ends, so Stop has something to stop (Review 4).
  if (scenario?.toolCall?.toolName === 'run_code' && /\bloop\b/i.test(message))
    return {
      ...scenario,
      toolCall: { toolName: 'run_code', input: { language: 'javascript', code: 'while (true) {}' } },
    }
  // "remember-tool I use pnpm" remembers "I use pnpm" (9.21).
  const fact = message.trim().split(/\s+/).slice(1).join(' ')
  if (scenario?.toolCall?.toolName === 'remember' && fact)
    return { ...scenario, toolCall: { toolName: 'remember', input: { fact } } }
  // "picture a lighthouse at dusk" makes "a lighthouse at dusk" (14.6); "change make it bluer"
  // changes the newest picture in the chat, by the ID its make_image result or label gave (14.7).
  if (firstWord(message) === 'change') {
    const ids = [...JSON.stringify(prompt).matchAll(/attachmentId\\?":\\?"([\w-]+)|\(id: ([\w-]+)\)/g)]
    const id = ids.at(-1)?.slice(1).find(Boolean)
    if (!id) return { about: '', text: 'There’s no picture in this chat to change.' }
    return { ...scenario!, toolCall: { toolName: 'make_image', input: { prompt: fact || 'Make it bluer', edit: id } } }
  }
  if (scenario?.toolCall?.toolName === 'make_image' && fact)
    return { ...scenario, toolCall: { toolName: 'make_image', input: { prompt: fact } } }
  // "search-document notice period" searches for "notice period"; "read-document 3 5" reads 3 to 5 (9.18).
  if (scenario?.toolCall?.toolName === 'search_document' && fact)
    return { ...scenario, toolCall: { toolName: 'search_document', input: { query: fact } } }
  if (scenario?.toolCall?.toolName === 'search_knowledge' && fact)
    return { ...scenario, toolCall: { toolName: 'search_knowledge', input: { query: fact } } }
  const [from, to] = fact.split(' ').map(Number)
  if (scenario?.toolCall?.toolName === 'read_document' && from)
    return { ...scenario, toolCall: { toolName: 'read_document', input: { from, ...(to && { to }) } } }
  // "add-reminder Call Sam" adds "Call Sam" (9.10).
  if (scenario?.toolCall?.toolName === 'add_reminder' && fact)
    return { ...scenario, toolCall: { toolName: 'add_reminder', input: { title: fact } } }
  // "fetch https://…" reads that link, and "open-link https://…" opens it (9.10).
  const link = /https?:\/\/\S+/.exec(message)?.[0]
  const linked = scenario?.toolCall?.toolName
  if ((linked === 'fetch_page' || linked === 'open_link') && link)
    return { ...scenario!, toolCall: { toolName: linked, input: { url: link } } }
  return scenario ?? defaultReply(message, system)
}

/** An MCP tool call from "mcp <tool> <json>", or why it can't. */
function mcpCall(message: string, tools: string[]): Scenario {
  const [, short = '', ...rest] = message.trim().split(/\s+/)
  const name = tools.find((t) => t.startsWith('mcp__') && (t === short || t.endsWith(`__${short}`)))
  if (!name) {
    const offered = tools.filter((t) => t.startsWith('mcp__'))
    return {
      about: '',
      text: offered.length
        ? `No MCP tool called ${short || '…'}. I have: ${offered.join(', ')}.`
        : 'This request gave me no MCP tools.',
    }
  }
  try {
    const input = rest.length ? (JSON.parse(rest.join(' ')) as Record<string, unknown>) : {}
    return { about: '', text: 'I’ll use that tool. ', toolCall: { toolName: name, input } }
  } catch {
    return { about: '', text: 'That input isn’t JSON.' }
  }
}

/** What Mock says once its tool has answered, or you said no to it. */
function afterTool(results: Extract<LanguageModelV4Prompt[number], { role: 'tool' }>['content']): Scenario {
  const result = results.find((r) => r.type === 'tool-result')
  const output = result?.type === 'tool-result' ? result.output : undefined
  // Workers' answers (hand_off): fanned in, one line each.
  if (result?.type === 'tool-result' && result.toolName === 'hand_off') {
    const lines = results.flatMap((r) =>
      r.type === 'tool-result' && (r.output.type === 'text' || r.output.type === 'error-text')
        ? [`- ${r.output.value.replace(/\s+/g, ' ').slice(0, 120)}`]
        : [],
    )
    return { about: '', text: `The workers came back:\n\n${lines.join('\n')}` }
  }
  if (output?.type === 'execution-denied') {
    return { about: '', text: `You said no, so I didn’t look it up. (I was told: “${output.reason ?? 'no'}”)` }
  }
  const said = output?.type === 'text' || output?.type === 'error-text' ? output.value : JSON.stringify(output?.value)
  if (result?.type === 'tool-result' && result.toolName === 'skill')
    return { about: '', text: `The skill says: ${said.replace(/\s+/g, ' ').slice(0, 160)}` }
  if (result?.type === 'tool-result' && result.toolName.startsWith('mcp__'))
    return { about: '', text: `The tool said: ${said}` }
  // As a real model is told: the picture shows under the reply, so don't repeat it.
  if (result?.type === 'tool-result' && result.toolName === 'make_image')
    return {
      about: '',
      text: output?.type === 'error-text' ? `I couldn’t make it: ${said}` : 'Here it is. Want anything changed?',
    }
  if (result?.type === 'tool-result' && result.toolName === 'fetch_page')
    return { about: '', text: `I read it. It starts: “${said.replace(/\s+/g, ' ').slice(0, 160)}…”` }
  if (
    result?.type === 'tool-result' &&
    ['open_link', 'list_shortcuts', 'remember', 'run_code'].includes(result.toolName)
  )
    return { about: '', text: `Done: ${said.replace(/\s+/g, ' ').slice(0, 160)}` }
  return { about: '', text: `The dictionary says: ${said}` }
}

/** About four characters a token, which is close enough for a fake. */
const tokens = (text: string): number => Math.ceil(text.length / 4)

/** All the text in a request. */
const promptText = (prompt: LanguageModelV4Prompt): string =>
  prompt
    .map((m) =>
      typeof m.content === 'string'
        ? m.content
        : m.content.map((p) => (p.type === 'text' || p.type === 'reasoning' ? p.text : '')).join(''),
    )
    .join('')

const usageOf = (input: number, output: number): LanguageModelV4Usage => ({
  inputTokens: { total: input, noCache: input, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: output, text: output, reasoning: undefined },
})

/** Splits text into words with their trailing spaces, so joining the pieces gives the text back. */
const words = (text: string): string[] => text.match(/\S+\s*|\s+/g) ?? []

/** The part of `text` that a cut-off or dropped reply gets through. */
function firstCut(text: string): string {
  const all = words(text)
  return all.slice(0, Math.ceil(all.length * 0.6)).join('')
}

async function* play(
  scenario: Scenario,
  inputTokens: number,
  speed: number,
  signal: AbortSignal | undefined,
): AsyncGenerator<LanguageModelV4StreamPart> {
  const pace = (scenario.pace ?? 30) * speed
  const wait = () => (pace ? sleep(pace, undefined, { signal }) : Promise.resolve())
  yield { type: 'stream-start', warnings: [] }
  if (scenario.start) await sleep(scenario.start * speed, undefined, { signal })

  if (scenario.search) {
    // A server tool: the provider runs it and streams the call and its result itself.
    const toolCallId = `mock-search-${Date.now()}`
    const input = JSON.stringify({ query: scenario.search })
    yield { type: 'tool-call', toolCallId, toolName: 'web_search', input, providerExecuted: true }
    await wait()
    yield { type: 'tool-result', toolCallId, toolName: 'web_search', result: SEARCH_RESULTS }
    for (const [i, result] of SEARCH_RESULTS.entries())
      yield { type: 'source', sourceType: 'url', id: `source-${i}`, url: result.url, title: result.title }
  }

  if (scenario.hiddenThought) {
    yield { type: 'reasoning-start', id: 'thinking' }
    await sleep(scenario.hiddenThought * speed, undefined, { signal })
    yield { type: 'reasoning-end', id: 'thinking' }
  }

  if (scenario.reasoning) {
    yield { type: 'reasoning-start', id: 'thinking' }
    for (const word of words(scenario.reasoning)) {
      await wait()
      yield { type: 'reasoning-delta', id: 'thinking', delta: word }
    }
    yield { type: 'reasoning-end', id: 'thinking' }
  }

  const text = scenario.text ?? ''
  const sent = scenario.cutOff || scenario.drop ? words(firstCut(text)) : words(text)
  yield { type: 'text-start', id: 'reply' }
  for (const word of sent) {
    await wait()
    yield { type: 'text-delta', id: 'reply', delta: word }
  }
  // Node's fetch says this when the server closes the connection mid-reply.
  if (scenario.drop) throw new TypeError('terminated', { cause: new Error('other side closed') })
  yield { type: 'text-end', id: 'reply' }
  if (scenario.toolCall) {
    const calls = [scenario.toolCall, ...(scenario.alsoCalls ?? [])]
    const at = Date.now()
    for (const [i, { toolName, input }] of calls.entries())
      yield {
        type: 'tool-call',
        toolCallId: i ? `mock-${at}-${i}` : `mock-${at}`,
        toolName,
        input: JSON.stringify(input),
      }
  }

  const output = tokens(sent.join('') + (scenario.reasoning ?? ''))
  const finishReason: LanguageModelV4FinishReason = scenario.cutOff
    ? { unified: 'length', raw: 'max_tokens' }
    : scenario.toolCall
      ? { unified: 'tool-calls', raw: 'tool_use' }
      : { unified: 'stop', raw: 'end_turn' }
  yield {
    type: 'finish',
    usage: usageOf(inputTokens, output),
    finishReason,
    // Search suggestions as Gemini sends them, for its card under the reply (providers/mock.ts).
    ...(scenario.search && { providerMetadata: { mock: { searchSuggestions: searchSuggestions(scenario.search) } } }),
  }
}

/** Suggestion chips shaped like Gemini's `searchEntryPoint.renderedContent`: styles, then links to Google. */
const searchSuggestions = (query: string): string =>
  '<style>.container{display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:8px;' +
  'font:14px/20px sans-serif}.chip{display:inline-block;border:1px solid;border-radius:16px;padding:5px 16px;' +
  'text-decoration:none}@media (prefers-color-scheme:light){.container{background:#fafafa}.chip{background:#fff;' +
  'border-color:#d2d2d2;color:#5e5e5e}}@media (prefers-color-scheme:dark){.container{background:#1f1f1f}' +
  '.chip{background:#2c2c2c;border-color:#3c4043;color:#fff}}</style><div class="container"><span>Google</span>' +
  `<a class="chip" href="https://www.google.com/search?q=${encodeURIComponent(query)}">${query.replace(/[<>&"]/g, '')}</a></div>`

/**
 * The thinking level Mock reports sending, as a provider's request body would. Like a real model
 * that tops out at High, it steps Extra high and Max down to High (shared/reasoning.ts reads it).
 */
export function mockEffort(reasoning: LanguageModelV4CallOptions['reasoning']): string | undefined {
  if (!reasoning || reasoning === 'provider-default') return undefined
  return reasoning === 'xhigh' || reasoning === 'max' ? 'high' : reasoning
}

/** With a thinking level set, Mock thinks first, saying how hard, unless its scenario has its own thinking. */
const withThinking = (scenario: Scenario, effort: string | undefined): Scenario =>
  !effort || effort === 'none' || scenario.reasoning || scenario.hiddenThought || scenario.status
    ? scenario
    : { ...scenario, reasoning: `Thinking at ${effort} effort before answering. ` }

export class MockModel implements LanguageModelV4 {
  readonly specificationVersion = 'v4'
  readonly provider = 'mock'
  readonly supportedUrls = {}

  private failed = 0

  /** `speed` scales every wait; tests pass 0. */
  constructor(
    readonly modelId: string,
    private speed = 1,
  ) {}

  async doStream(options: LanguageModelV4CallOptions) {
    const limits = MOCK_LIMITS[this.modelId]
    const fits = !limits || tokens(promptText(options.prompt)) <= roomToSend(limits)
    const picked = !fits
      ? SCENARIOS['too-long']!
      : BLIND.has(this.modelId) && hasImage(options.prompt)
        ? NO_IMAGES
        : pickScenario(
            options.prompt,
            (options.tools ?? []).map((t) => t.name),
          )
    const format = options.responseFormat
    const scenario =
      format?.type === 'json' && format.schema && !picked.status && this.modelId !== 'mock-mini'
        ? { about: '', pace: 15, text: JSON.stringify(exampleOf(format.schema as Record<string, unknown>), null, 2) }
        : picked
    if (scenario.status && (scenario.failures === undefined || this.failed++ < scenario.failures)) {
      // A real request takes a moment to fail, and a failed request throws before any stream exists.
      await sleep(300 * this.speed, undefined, { signal: options.abortSignal })
      throw new APICallError({
        message: JSON.parse(scenario.body ?? '{}').error?.message ?? `Mock error ${scenario.status}`,
        url: 'mock://messages',
        requestBodyValues: {},
        statusCode: scenario.status,
        responseHeaders: scenario.headers,
        responseBody: scenario.body,
      })
    }
    const effort = mockEffort(options.reasoning)
    const thinking = withThinking(scenario, effort)
    const parts = play(thinking, tokens(JSON.stringify(options.prompt)), this.speed, options.abortSignal)
    const stream = new ReadableStream<LanguageModelV4StreamPart>({
      async pull(controller) {
        try {
          const next = await parts.next()
          if (next.done) controller.close()
          else controller.enqueue(next.value)
        } catch (error) {
          controller.enqueue({ type: 'error', error })
          controller.close()
        }
      },
      async cancel() {
        await parts.return(undefined)
      },
    })
    return { stream, ...(effort ? { request: { body: { reasoning_effort: effort } } } : {}) }
  }

  async doGenerate(options: LanguageModelV4CallOptions) {
    const { stream } = await this.doStream(options)
    let reply = ''
    let usage = usageOf(0, 0)
    let finishReason: LanguageModelV4FinishReason = { unified: 'other', raw: undefined }
    for await (const part of stream) {
      if (part.type === 'text-delta') reply += part.delta
      else if (part.type === 'error') throw part.error
      else if (part.type === 'finish') ({ usage, finishReason } = part)
    }
    const content: LanguageModelV4Content[] = [{ type: 'text', text: reply }]
    return { content, finishReason, usage, warnings: [] }
  }
}

/** Transcribes nothing: it says how much audio it got, so attaching audio can be tried without an OpenAI key. */
export class MockTranscriptionModel implements TranscriptionModelV4 {
  readonly specificationVersion = 'v4'
  readonly provider = 'mock'
  readonly modelId: string

  /** `speakers`: answers as Gemini does when asked who said what (8.14), with two speakers. */
  constructor(private readonly options: { speakers?: boolean } = {}) {
    this.modelId = options.speakers ? 'mock-speakers' : 'mock-transcribe'
  }

  async doGenerate({
    audio,
    abortSignal,
  }: {
    audio: Uint8Array | string
    abortSignal?: AbortSignal
  }): Promise<TranscriptionModelV4Result> {
    // Stops when its chip is removed, as a real one does (7.22).
    await sleep(800, undefined, { signal: abortSignal })
    const size = typeof audio === 'string' ? Math.round((audio.length * 3) / 4) : audio.byteLength
    if (this.options.speakers) {
      const turns = [
        ['spk:0', `This is Mock telling ${Math.round(size / 1024)} KB of audio apart.`],
        ['spk:1', 'And this is its second voice.'],
        ['spk:0', 'Add a Gemini key for real speakers.'],
      ]
      const body = {
        status: 'completed',
        steps: [
          {
            type: 'model_output',
            content: [
              {
                type: 'text',
                text: turns.map(([, text]) => text).join(' '),
                annotations: turns.map(([speaker, text]) => ({ type: 'word_info', speaker, text })),
              },
            ],
          },
        ],
      }
      return {
        text: body.steps[0]!.content[0]!.text,
        segments: [],
        language: 'en',
        durationInSeconds: undefined,
        warnings: [],
        response: { timestamp: new Date(), modelId: this.modelId, body },
      }
    }
    return {
      text: `This is Mock's transcript of ${Math.round(size / 1024)} KB of audio. Add an OpenAI key for a real one.`,
      segments: [],
      language: 'en',
      durationInSeconds: undefined,
      warnings: [],
      response: { timestamp: new Date(), modelId: this.modelId },
    }
  }
}

/**
 * Mock's voice (12.25): a moment of silence for each piece of a reply, as a WAV, so reading aloud
 * with "OpenAI" can be tried, and its Stop, without a key. Development builds only, like Mock.
 */
export class MockSpeechModel implements SpeechModelV4 {
  readonly specificationVersion = 'v4'
  readonly provider = 'mock'
  readonly modelId = 'mock-speech'

  async doGenerate({ text, abortSignal }: { text: string; abortSignal?: AbortSignal }) {
    await sleep(300, undefined, { signal: abortSignal })
    // A quarter of a second a word, quiet: 8 kHz, 8-bit, mono.
    const samples = Math.round(text.split(/\s+/).length * 0.25 * 8000)
    const wav = new Uint8Array(44 + samples).fill(128)
    const view = new DataView(wav.buffer)
    const write = (at: number, s: string): void => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
    write(0, 'RIFF')
    view.setUint32(4, 36 + samples, true)
    write(8, 'WAVEfmt ')
    view.setUint32(16, 16, true)
    view.setUint16(20, 1, true)
    view.setUint16(22, 1, true)
    view.setUint32(24, 8000, true)
    view.setUint32(28, 8000, true)
    view.setUint16(32, 1, true)
    view.setUint16(34, 8, true)
    write(36, 'data')
    view.setUint32(40, samples, true)
    return { audio: wav, warnings: [], response: { timestamp: new Date(), modelId: this.modelId } }
  }
}

/**
 * Mock's pictures (14.6): a square in a colour picked from the prompt, so two prompts look different
 * and the same one looks the same. A prompt with "fail" in it fails as a provider's refusal does,
 * to try what a reply says then.
 */
export class MockImageModel implements ImageModelV4 {
  readonly specificationVersion = 'v4'
  readonly provider = 'mock'
  readonly modelId = 'mock-image'
  readonly maxImagesPerCall = 1

  async doGenerate({ prompt, abortSignal }: ImageModelV4CallOptions) {
    await sleep(800, undefined, { signal: abortSignal })
    if (/\bfail\b/i.test(prompt ?? '')) {
      throw new APICallError({
        message: 'Your request was rejected by the safety system.',
        url: 'https://mock.invalid/images',
        requestBodyValues: {},
        statusCode: 400,
        isRetryable: false,
      })
    }
    return {
      images: [squarePng(colourOf(prompt ?? ''), 256)],
      mediaTypes: ['image/png'],
      warnings: [],
      response: { timestamp: new Date(), modelId: this.modelId, headers: undefined },
    }
  }
}

/** How many numbers Mock's embeddings have. */
export const MOCK_DIMENSIONS = 64

/**
 * Mock's embedding model (14.8): each word (as keyword search sees it, plurals made singular) adds
 * to one of 64 numbers picked by its hash. Texts sharing words come out close, ones that don't
 * share any about 0: it compares words, not meaning, but it's free, quick and always the same, for
 * trying what embeddings do. "fail" in a text fails as a provider's error does.
 */
export class MockEmbeddingModel implements EmbeddingModelV4 {
  readonly specificationVersion = 'v4'
  readonly provider = 'mock'
  readonly modelId = 'mock-embed'
  readonly maxEmbeddingsPerCall = 100
  readonly supportsParallelCalls = true

  async doEmbed({ values, abortSignal }: EmbeddingModelV4CallOptions) {
    await sleep(50, undefined, { signal: abortSignal })
    if (values.some((v) => /\bfail\b/i.test(v))) {
      throw new APICallError({
        message: 'The embedding model is overloaded.',
        url: 'https://mock.invalid/embeddings',
        requestBodyValues: {},
        statusCode: 400,
        isRetryable: false,
      })
    }
    return {
      embeddings: values.map(mockVector),
      usage: { tokens: values.reduce((sum, v) => sum + Math.ceil(v.length / 4), 0) },
      warnings: [],
    }
  }
}

function mockVector(text: string): number[] {
  const vector = new Array<number>(MOCK_DIMENSIONS).fill(0)
  for (const word of searchWords(text)) {
    let hash = 0
    for (const char of word) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
    vector[hash % MOCK_DIMENSIONS]! += 1
  }
  return vector
}

/** A colour from text: its hash's hue, full and fairly light. */
function colourOf(text: string): [number, number, number] {
  let hash = 0
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  const hue = hash % 360
  const f = (n: number): number => {
    const k = (n + hue / 30) % 12
    return Math.round(255 * (0.6 - 0.35 * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
  }
  return [f(0), f(8), f(4)]
}

/** A PNG of one colour, `size` pixels square. */
function squarePng([r, g, b]: [number, number, number], size: number): Uint8Array {
  const row = new Uint8Array(1 + size * 3)
  for (let x = 0; x < size; x++) row.set([r, g, b], 1 + x * 3)
  const pixels = new Uint8Array(row.length * size)
  for (let y = 0; y < size; y++) pixels.set(row, y * row.length)
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, size)
  view.setUint32(4, size)
  header.set([8, 2, 0, 0, 0], 8)
  return concat([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', new Uint8Array()),
  ])
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const body = concat([new TextEncoder().encode(type), data])
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  out.set(body, 4)
  view.setUint32(8 + data.length, crc32(body))
  return out
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of data) {
    crc ^= byte
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
  }
  return (crc ^ 0xffffffff) >>> 0
}
