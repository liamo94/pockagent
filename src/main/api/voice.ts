import { Menu, systemPreferences } from 'electron'
import {
  elevenLabsRecogniser,
  listen,
  macRecogniser,
  openAIRecogniser,
  type LiveRecogniser,
  type Listening,
} from '@core/ai/dictation'
import type { ApiGroups } from '@shared/api'
import { AUDIO_SERVICES } from '@shared/dictation'
import type { UsageEntry } from '@shared/types'
import type { AppContext } from '../app-context'

/** Listening as you speak (12.25), by the id the window gave it. */
const listening = new Map<string, Listening>()

/** The live recogniser Settings' transcriber has, or null for one that writes the words when you stop. */
async function recogniserFor(ctx: AppContext, chatId?: string): Promise<LiveRecogniser | null> {
  const { transcriber, transcriptionLanguage, localOnly } = ctx.settings.settings
  const log = (entry: UsageEntry) => void ctx.store.logUsage(entry).catch(() => {})
  if (transcriber === 'mac' && ctx.streamHelper)
    return macRecogniser(ctx.streamHelper, { language: transcriptionLanguage, download: !localOnly })
  if (transcriber === 'openai') {
    const choice = await ctx.providers.liveTranscriptionModel()
    if (choice) return openAIRecogniser(choice, log, { ...(chatId && { chatId }) })
  }
  // Without its key, or in local-only mode, it records and the usual fallback transcribes it.
  if (transcriber === 'elevenlabs' && !localOnly) {
    const key = await ctx.audioKeys.get('elevenlabs')
    if (key) return elevenLabsRecogniser(key, log, { language: transcriptionLanguage, ...(chatId && { chatId }) })
  }
  return null
}

/**
 * Voice input (10.4): macOS asks once whether pockagent may use the microphone. Words as you speak
 * (12.25): the window sends the microphone's sound as it comes, and gets back what's been heard.
 * The keys of transcription services you bring, and macOS Dictation for when you use your own.
 */
export const voiceApi = (ctx: AppContext): ApiGroups['voice'] => ({
  allowMicrophone: async () => {
    if (process.platform !== 'darwin') return true
    if (systemPreferences.getMediaAccessStatus('microphone') === 'granted') return true
    return ctx.chatWindow.whileAsking(() => systemPreferences.askForMediaAccess('microphone'))
  },
  serviceKeys: async () =>
    Object.fromEntries(
      await Promise.all(AUDIO_SERVICES.map(async (service) => [service, await ctx.audioKeys.hint(service)] as const)),
    ) as Awaited<ReturnType<ApiGroups['voice']['serviceKeys']>>,
  setServiceKey: async (service, key) => {
    if (key?.trim()) await ctx.audioKeys.set(service, key.trim())
    else await ctx.audioKeys.remove(service)
  },
  // Edit → Start Dictation's own action, sent to the focused field (the composer).
  startSystemDictation: async () => {
    if (process.platform === 'darwin') Menu.sendActionToFirstResponder('startDictation:')
  },
  listen: async (id, chatId) => {
    const recogniser = await recogniserFor(ctx, chatId)
    if (!recogniser) return null
    listening.set(
      id,
      listen(recogniser, (heard) => ctx.emit({ type: 'heard', id, ...heard })),
    )
    return { rate: recogniser.rate }
  },
  hear: async (id, pcm) => listening.get(id)?.hear(pcm),
  stopListening: async (id) => {
    const session = listening.get(id)
    listening.delete(id)
    return session ? session.stop() : ''
  },
  cancelListening: async (id) => {
    listening.get(id)?.cancel()
    listening.delete(id)
  },
})
