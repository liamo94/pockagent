import { useState } from 'react'
import { toast } from 'sonner'
import { findSecrets, maskSecrets } from '@shared/secrets'
import { api, reportErrors } from './api'
import { masksFor } from './secrets'
import { draftAttachment, useStore } from './store'

/** The pull requests whose Fix it is on its way, by chat: the card, chip and line can all show it. */
const sending = new Set<string>()

/**
 * Fix it (15.7): the pull request's failed checks, with their failing lines, go into the chat as
 * its next message, as if typed: at once, or after the reply that's running. The chat fixes them
 * in its own folder and pushes, and a merge waiting from 15.6 moves on to that push.
 */
export async function fixIt(chatId: string, folder: string, pr: number): Promise<void> {
  const key = `${chatId}#${pr}`
  if (sending.has(key)) return
  sending.add(key)
  try {
    const { text, log } = await api.folders.fixItMessage(folder, pr)
    // A log can print a token GitHub didn't know to hide: masked, as the composer masks one you
    // typed, unless Settings says not to look.
    const secrets = (useStore.getState().settings?.checkSecrets ?? true) ? findSecrets(log.markdown) : []
    const markdown = secrets.length ? maskSecrets(log.markdown, secrets, masksFor(chatId)) : log.markdown
    if (secrets.length) toast('The checks’ log had a key or password in it, so it’s masked in the attached log.')
    // The log is the CI's, so it goes as a page from GitHub: the model reads it as outside text,
    // and the chat's tools that ask after outside text ask (group B review).
    const page = draftAttachment({
      kind: 'page',
      name: log.title,
      mediaType: 'text/markdown',
      data: new TextEncoder().encode(markdown),
      page: { url: log.url, title: log.title, words: markdown.split(/\s+/).filter(Boolean).length },
    })
    useStore.getState().queueMessage(chatId, { text, attachments: [page] })
    // Sent: the "Check failed" line has done its job.
    await api.chats.checksNotice(chatId, 'dismissed')
  } finally {
    sending.delete(key)
  }
}

/** Fix it for a button: one at a time, the button busy while GitHub's logs are read. */
export function useFixIt(): { fixing: boolean; fix: (chatId: string, folder: string, pr: number) => void } {
  const [fixing, setFixing] = useState(false)
  const fix = (chatId: string, folder: string, pr: number): void => {
    if (fixing) return
    setFixing(true)
    reportErrors(fixIt(chatId, folder, pr).finally(() => setFixing(false)))
  }
  return { fixing, fix }
}
