import { useEffect, useState } from 'react'
import { recordedReasoning } from '@shared/reasoning'
import { recordedInstructions } from '@shared/requests'
import type { ModelRef, ReasoningLevel, RecordedRequest } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { api, reportErrors } from '@/lib/api'
import { modelName, sameModel } from '@/lib/format'
import { useStore } from '@/lib/store'

/** How hard the model thinks first. The AI SDK turns each into the provider's own setting. */
const REASONING: [ReasoningLevel, string][] = [
  ['provider-default', 'The model’s default'],
  ['none', 'Off'],
  ['minimal', 'Minimal'],
  ['low', 'Low'],
  ['medium', 'Medium'],
  ['high', 'High'],
  ['xhigh', 'Extra high'],
  ['max', 'Max'],
]

const key = (ref: ModelRef): string => `${ref.providerId}/${ref.modelId}`

const SELECT =
  'h-control-md w-full rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-foreground/40 dark:bg-input/30'

/**
 * Sends a reply's request again with another model, reasoning level or system prompt. Main
 * rebuilds it from the chat (core/chats/chat-service.ts), and the replay shows up in the list,
 * where it opens once it starts. See docs/concepts/requests.md.
 */
export function ReplayForm({ request, onClose }: { request: RecordedRequest; onClose: () => void }) {
  const providers = useStore((s) => s.providers).filter((p) => p.connected)
  const requests = useStore((s) => s.requests)
  const [model, setModel] = useState(key(request.model))
  const [reasoning, setReasoning] = useState<ReasoningLevel>(() => recordedReasoning(request.call))
  const [instructions, setInstructions] = useState(() => recordedInstructions(request.call))
  // The requests already listed when you pressed Replay, so the new one can be told apart.
  const [before, setBefore] = useState<Set<string> | null>(null)
  const models = useStore((s) => s.models)
  const chosen = models.find((m) => key(m) === model)
  const thinks = chosen?.capabilities?.reasoning !== false

  // Opens the replay as soon as the recorder has it.
  useEffect(() => {
    if (!before) return
    const replay = requests.find(
      (r) => r.label.kind === 'replay' && r.label.replays === request.id && !before.has(r.id),
    )
    if (replay) useStore.getState().inspectRequest(replay.id)
  }, [requests, before, request.id])

  const send = (): void => {
    const ref = chosen ?? request.model
    setBefore(new Set(requests.map((r) => r.id)))
    reportErrors(
      api.inspector
        .replay(request.id, { model: ref, reasoning: thinks ? reasoning : 'provider-default', instructions })
        .catch((error: Error) => {
          setBefore(null)
          throw error
        }),
    )
  }

  return (
    <div className="flex flex-col gap-2.5 rounded-lg border bg-card p-3">
      <p className="text-xs text-muted-foreground">
        Sends the chat as it was before this reply again, attachments and all, with whatever you change here. It costs
        what a reply costs. The replay shows up in the list, and nothing is saved to the chat.
      </p>
      <label className="flex flex-col gap-1">
        <span className="text-2xs text-muted-foreground">Model</span>
        <select className={SELECT} value={model} onChange={(e) => setModel(e.target.value)}>
          {!providers.some((p) => p.models.some((m) => sameModel(m, request.model))) && (
            <option value={key(request.model)}>{modelName(models, request.model)}</option>
          )}
          {providers.map((p) => (
            <optgroup key={p.id} label={p.name}>
              {p.models.map((m) => (
                <option key={key(m)} value={key(m)}>
                  {m.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1" title={thinks ? undefined : 'This model doesn’t think first.'}>
        <span className="text-2xs text-muted-foreground">Reasoning</span>
        <select
          className={SELECT}
          value={thinks ? reasoning : 'provider-default'}
          disabled={!thinks}
          onChange={(e) => setReasoning(e.target.value as ReasoningLevel)}
        >
          {REASONING.map(([level, name]) => (
            <option key={level} value={level}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-2xs text-muted-foreground">System prompt</span>
        <Textarea
          className="max-h-48 font-mono text-xs"
          value={instructions}
          placeholder="None"
          onChange={(e) => setInstructions(e.target.value)}
        />
      </label>
      <div className="flex justify-end gap-2">
        <Button size="md" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button size="md" disabled={!!before} onClick={send}>
          {before ? 'Sending…' : 'Replay'}
        </Button>
      </div>
    </div>
  )
}
