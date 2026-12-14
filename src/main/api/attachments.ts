import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { app, shell } from 'electron'
import { readPdf } from '@core/ai/context/pdf'
import { macLanguages } from '@core/ai/harness/helper/mac-transcription'
import { fetchLink } from '@core/ai/context/web-page'
import { attachmentFileName } from '@core/lib/file-name'
import type { ApiGroups } from '@shared/api'
import { isLocalAddress, LOCAL_ONLY } from '@shared/local-only'
import { MAX_VIDEO_BYTES, soundtrackName, videoType } from '@shared/audio'
import { documentType } from '@shared/documents'
import type { AttachmentFile, AttachmentInput } from '@shared/types'
import type { AppContext } from '../app-context'
import { writeCopy } from '../attachment-copies'
import { checkAttachments } from '../attachments'
import { exclusive } from '../exclusive'
import { platform } from '../platform'
import { pageRenderer } from '../rendered-page'
import { pickScreenshot } from '../screenshot'

export const attachmentsApi = ({
  transcriber,
  helper,
  scans,
  pictures,
  settings,
  store,
  chats,
  chatWindow,
  documents,
  emit,
}: AppContext): ApiGroups['attachments'] => {
  /** Transcriptions running, by the id the UI gave each, to stop when its chip goes (7.22). */
  const transcribing = new Map<string, AbortController>()

  /** Transcribes audio for a message, telling the chip `id` when the Mac downloads a language first. */
  const transcribe = async (input: {
    name: string
    data: Uint8Array
    seconds: number | null
    chatId: string
    id: string
    signal: AbortSignal
  }): Promise<AttachmentInput> => {
    const { id, ...rest } = input
    const done = await transcriber.transcribe({
      ...rest,
      downloading: (language) => emit({ type: 'transcription-downloading', id, language }),
    })
    return {
      kind: 'audio',
      name: done.name,
      mediaType: done.mediaType,
      data: done.data,
      audio: { ...done.info, transcript: done.text },
    }
  }

  /**
   * An attachment's bytes, and the name to write them under (attachmentFileName): from the database
   * for a saved one, as they are for one in the composer.
   */
  const bytesOf = async (file: AttachmentFile): Promise<{ fileName: string; data: Uint8Array }> => {
    const found = 'data' in file ? file : await store.getAttachmentData(file.id)
    if (!found) throw new Error(`${file.name} isn’t there any more.`)
    return { fileName: attachmentFileName(file.name, found.mediaType, found.kind), data: found.data }
  }

  return {
    describePdf: async (name, data) => {
      checkAttachments([{ kind: 'pdf', name, mediaType: 'application/pdf', data }])
      const { info } = await readPdf(name, data)
      // Its scans start being read now, so they're likely read by the time you send.
      if (info.scanned) void scans.read(name, data)
      return info
    },
    readScan: async (name, data, id) => {
      const read = await scans.read(name, data, (done, total) => emit({ type: 'scan-progress', id, read: done, total }))
      if (read.failed) throw new Error(`The scanned pages of ${name} couldn’t be read: ${read.failed}`)
      return { info: read.info, text: read.text }
    },
    describeDocument: async (name, data) => {
      const type = documentType(name)
      if (!type) throw new Error(`${name} isn’t a document pockagent reads.`)
      checkAttachments([{ kind: 'document', name, mediaType: type.mediaType, data }])
      return (await documents.read(name, type.format, data)).info
    },
    readWithApp: async (name, data) => {
      const type = documentType(name)
      if (!type) throw new Error(`${name} isn’t a document pockagent reads.`)
      checkAttachments([{ kind: 'document', name, mediaType: type.mediaType, data }])
      const done = await documents.readWithApp(name, data)
      return { kind: 'document', name: done.name, mediaType: done.mediaType, data: done.data, document: done.read.info }
    },
    transcribe: async (name, data, seconds, chatId, id) => {
      const stop = new AbortController()
      transcribing.set(id, stop)
      return transcribe({ name, data, seconds, chatId, id, signal: stop.signal }).finally(() => transcribing.delete(id))
    },
    transcribeVideo: async (video, name, chatId, id) => {
      if (!videoType(name)) throw new Error(`${name} isn’t a video pockagent can transcribe.`)
      if ('data' in video && video.data.byteLength > MAX_VIDEO_BYTES) throw new Error(`${name} is too large to attach.`)
      if ('path' in video && !videoType(video.path)) throw new Error(`${name} isn’t a video pockagent can transcribe.`)
      const stop = new AbortController()
      transcribing.set(id, stop)
      try {
        const data = await platform.soundtrack(video, name, stop.signal)
        stop.signal.throwIfAborted()
        emit({ type: 'soundtrack-taken', id })
        const done = await transcribe({
          name: soundtrackName(name),
          data,
          seconds: null,
          chatId,
          id,
          signal: stop.signal,
        })
        return { ...done, audio: { ...done.audio!, video: name } }
      } finally {
        transcribing.delete(id)
      }
    },
    labelSpeakers: async (name, data, seconds, chatId, id) => {
      checkAttachments([
        { kind: 'audio', name, mediaType: 'audio/mp4', data, audio: { seconds, words: 0, transcript: '' } },
      ])
      const stop = new AbortController()
      transcribing.set(id, stop)
      const done = await transcriber
        .labelSpeakers({ name, data, seconds, chatId, signal: stop.signal })
        .finally(() => transcribing.delete(id))
      return {
        kind: 'audio',
        name: done.name,
        mediaType: done.mediaType,
        data: done.data,
        audio: { ...done.info, transcript: done.text },
      }
    },
    stopTranscribing: async (id) => transcribing.get(id)?.abort(),
    transcriptionLanguages: async () =>
      process.platform === 'darwin' ? macLanguages(helper) : { current: null, languages: [] },
    text: async (id) => {
      const found = await store.getAttachmentData(id)
      if (!found) return null
      // A transcript or a document's text is saved beside the file; a page's Markdown or a folder's
      // tree is the attachment itself.
      return found.text ?? (found.mediaType.startsWith('text/') ? new TextDecoder().decode(found.data) : null)
    },
    sendPdfAsText: (id, asText) => chats.sendPdfAsText(id, asText),
    pictures: async (file, paths) => {
      const { data } = await bytesOf(file)
      // One in the composer is kept by its bytes, as it has no ID yet.
      const id = 'id' in file ? file.id : `draft:${createHash('sha1').update(data).digest('hex')}`
      return pictures.read(id, data, paths)
    },
    sendPictures: (id, send) => chats.sendPictures(id, send),
    sendWhole: (id, whole) => chats.sendWhole(id, whole),
    describeImage: (mediaType, data, chatId) => chats.describeImage(chatId, { mediaType, data }),
    describeSentImage: (id) => chats.describeSentImage(id),
    open: async (file, how) => {
      const { fileName, data } = await bytesOf(file)
      const path = await writeCopy(fileName, data)
      if (how === 'look') return chatWindow.previewFile(path, file.name)
      // attachmentFileName adds .txt after an extension macOS would run, but a list can miss one.
      await platform.quarantine(path)
      const error = await shell.openPath(path)
      if (error) throw new Error(`${file.name} couldn’t be opened: ${error}`)
    },
    saveAs: async (file) => {
      const { fileName, data } = await bytesOf(file)
      const path = await chatWindow.saveDialog({ defaultPath: join(app.getPath('downloads'), fileName) })
      if (!path) return null
      await writeFile(path, data)
      await platform.quarantine(path)
      return basename(path)
    },
    choose: () => chatWindow.openDialog({ properties: ['openFile', 'multiSelections'], buttonLabel: 'Attach' }),
    screenshot: async () => {
      let image: AttachmentInput | null = null
      // Skipped, so null, while ⌃⌥A or ⌃⌥S is using the clipboard or the screen.
      await exclusive(async () => {
        image = await pickScreenshot(chatWindow)
      })()
      return image
    },
    fetchLink: async (url) => {
      if (settings.settings.localOnly && !isLocalAddress(url)) {
        throw new Error(`${LOCAL_ONLY}, so pockagent won’t fetch pages from the internet.`)
      }
      const fetched = await fetchLink(url, globalThis.fetch, { render: pageRenderer(settings) })
      if (fetched.kind === 'file') return { file: fetched }
      const { info, text } = fetched
      return {
        page: {
          kind: 'page',
          name: info.title,
          mediaType: 'text/markdown',
          data: new TextEncoder().encode(text),
          page: info,
        },
      }
    },
  }
}
