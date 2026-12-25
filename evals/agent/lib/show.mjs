// Prints a run's transcript briefly: node evals/agent/lib/show.mjs results/<run>/<case>-1.jsonl
import { readFileSync } from 'node:fs'
import console from 'node:console'
import process from 'node:process'
import { digest } from './claude.mjs'

const events = readFileSync(process.argv[2], 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l))
const width = Number(process.argv[3] ?? 400)
for (const e of events) {
  if (e.type === 'user' && typeof e.message?.content === 'string')
    console.log(`\n### USER: ${e.message.content.slice(0, width)}`)
  const content = e.message?.content
  if (!Array.isArray(content)) continue
  for (const part of content) {
    if (e.type === 'assistant' && part.type === 'text') console.log(`\n> ${part.text.slice(0, width * 2)}`)
    if (e.type === 'assistant' && part.type === 'tool_use')
      console.log(`\n$ ${part.name} ${JSON.stringify(part.input).slice(0, width)}`)
    if (e.type === 'user' && part.type === 'tool_result') {
      const text =
        typeof part.content === 'string' ? part.content : (part.content ?? []).map((c) => c.text ?? '').join('\n')
      console.log(`  ${part.is_error ? 'ERR ' : ''}→ ${text.slice(0, width).replace(/\n/g, ' ⏎ ')}`)
    }
  }
}
const d = digest(events)
console.log(`\n-- ${d.calls.length} tool calls, $${d.cost.toFixed(2)}, ${Math.round(d.durationMs / 1000)}s`)
