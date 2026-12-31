import { toast } from 'sonner'
import { commandContext, currentModelInfo, currentReasoning } from '@shared/command-context'
import type { CommandContext } from '@shared/commands'
import { listOr } from '@shared/format'
import { frecency, pickKey } from '@shared/frecency'
import { fuzzySort } from '@shared/fuzzy'
import { HARNESS_MODES } from '@shared/harness-mode'
import { sameModel } from '@shared/model-ref'
import { levelToSend, thinkingLevels, thinkingName } from '@shared/reasoning'
import { slashCommandId, slashPickKey, slashTitle, slashUnavailable, type SlashBuiltin } from '@shared/slash-commands'
import { isReviewKind } from '@shared/review'
import { rerunWith } from '@/components/palette/model-pages'
import { api, reportErrors } from './api'
import { runCommand } from './commands'
import { useStore } from './store'

/**
 * The built-ins that do something with what you type after them (`/rename Tidy notes`). Each runs
 * only once its ⌘K command applies; typed with nothing after it, the ⌘K command runs instead and
 * asks. /new and /background are the composer's, which sends their text.
 */
const WITH_TEXT: Record<string, (text: string, ctx: CommandContext) => void> = {
  // The text goes to the summary's instructions, as Claude Code's /compact does.
  compact: (text, ctx) => reportErrors(api.messages.compact(ctx.chat!.id, text)),
  btw: (text, ctx) => reportErrors(useStore.getState().askAside(ctx.chat!.id, text)),
  rename: (text, ctx) => reportErrors(api.chats.rename(ctx.chat!.id, text)),
  tag: (text, ctx) => reportErrors(api.chats.tag([ctx.chat!.id], text).then(() => void toast(`Tagged “${text}”.`))),
  remember: (text) =>
    reportErrors(
      api.memory.add(text).then((fact) =>
        toast('Remembered.', {
          description: fact.text,
          action: { label: 'Undo', onClick: () => reportErrors(api.memory.delete(fact.id)) },
        }),
      ),
    ),
  // Rerun with model, straight to the best match, as /model switches.
  retry: (text) => {
    const model = bestModel(text, false)
    if (model) rerunWith(model)
  },
  resume: (text) => useStore.getState().openPalette('chat', text),
  model: (text) => {
    const model = bestModel(text, true)
    if (!model) return
    reportErrors(
      useStore
        .getState()
        .setModel({ providerId: model.providerId, modelId: model.modelId })
        .then(() => void toast(`Switched to ${model.name}.`)),
    )
  },
  think: (text) => {
    const state = useStore.getState()
    const info = currentModelInfo(state)
    const levels = thinkingLevels(info, levelToSend(currentReasoning(state), info ?? undefined))
    const level = fuzzySort(levels, text, thinkingName)[0]
    if (!level) return void toast(`Thinking can be ${listOr(levels.map((l) => thinkingName(l)))}.`)
    reportErrors(state.setReasoning(level).then(() => void toast(`Thinking: ${thinkingName(level)}.`)))
  },
  mode: (text, ctx) => {
    const modes = HARNESS_MODES.filter((m) => ctx.harnessModes!.includes(m.mode))
    const mode = fuzzySort(modes, text, (m) => `${m.name} ${m.mode}`)[0]
    if (!mode) return void toast(`The mode can be ${listOr(modes.map((m) => m.name))}.`)
    reportErrors(useStore.getState().setHarnessMode(mode.mode))
  },
  persona: (text) => {
    const state = useStore.getState()
    if (/^(none|off)$/i.test(text)) return reportErrors(state.setPersona(null))
    const persona = fuzzySort(state.personas, text, (p) => p.name)[0]
    if (!persona) return void toast(`No persona matches “${text}”.`)
    reportErrors(state.setPersona(persona.id))
  },
  project: (text) => useStore.getState().openPalette('folder', text),
  switch: (text) => useStore.getState().openPalette('branches', text),
  open: (text) => useStore.getState().openPalette('open-in', text),
  file: (text) => useStore.getState().openPalette('files', text),
  settings: (text) => {
    const state = useStore.getState()
    state.openSettings()
    state.setSettingsQuery(text)
  },
}

/** The pages of Settings the built-ins without a ⌘K command open. */
const SETTINGS: Record<string, string> = { mcp: 'MCP servers', skills: 'Skills', memory: 'Memory' }

/**
 * The connected model `text` names best: the chat's provider's first, then the ones you pick most.
 * Says so when none does, or, `switching`, when it's the one the chat is on.
 */
function bestModel(text: string, switching: boolean): { providerId: string; modelId: string; name: string } | null {
  const state = useStore.getState()
  const current = commandContext(state).providerName ? currentModelInfo(state) : null
  const connected = state.providers.filter((p) => p.connected)
  const models = [
    ...connected.filter((p) => p.id === current?.providerId),
    ...connected.filter((p) => p.id !== current?.providerId),
  ].flatMap((p) => p.models)
  const now = Date.now()
  const model = fuzzySort(
    models,
    text,
    (m) => `${m.name} ${m.modelId}`,
    (m) => frecency(state.picks, pickKey.model(m), now),
  )[0]
  if (!model) toast(`No model matches “${text}”.`)
  else if (switching && current && sameModel(model, current)) {
    toast(`Already on ${model.name}.`)
    return null
  }
  return model ?? null
}

/**
 * Runs one of pockagent's own / commands with what you typed after it ('' for nothing). One that
 * can't run now says why, as its ⌘K command does, and nothing is sent; so does one that takes no
 * text typed with some (`/fork try Postgres`), which keeps it. Returns whether it ran.
 */
export function runSlash(builtin: SlashBuiltin, text: string): boolean {
  const state = useStore.getState()
  const ctx = commandContext(state)
  const why = slashUnavailable(builtin, ctx)
  if (why) {
    toast(`Can’t /${builtin.name} now: ${why}.`)
    return false
  }
  if (text.trim() && !builtin.hint) {
    toast(`/${builtin.name} takes nothing after it, so nothing ran.`, {
      description: 'Send it on its own, then your message.',
    })
    return false
  }
  const id = slashCommandId(builtin, ctx)
  // For the / menu's Recent, and a / pick counts toward ⌘K's scores, as a pick there does.
  state.addPick(slashPickKey({ kind: 'builtin', builtin, name: builtin.name, title: slashTitle(builtin, ctx) }))
  if (id) state.addPick(pickKey.command(id))
  const withText = WITH_TEXT[builtin.name]
  if (text.trim() && withText) withText(text.trim(), ctx)
  // Keyboard shortcuts, at the / commands.
  else if (builtin.name === 'help') state.openPalette('shortcuts', '/')
  else if (id) runCommand(id)
  else if (SETTINGS[builtin.name]) state.showSetting(SETTINGS[builtin.name]!)
  // A review command sends a message, which only the composer does (sendReview).
  else if (isReviewKind(builtin.name)) toast(`Type /${builtin.name} in the composer, then press ↩.`)
  // /btw, with nothing to ask.
  else toast(`Type ${builtin.hint} after /${builtin.name}.`)
  return true
}
