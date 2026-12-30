import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { create } from 'zustand'
import { isBusy } from '@shared/chat-status'
import { findSecrets, maskSecrets } from '@shared/secrets'
import { api, reportErrors } from './api'
import { masksFor } from './secrets'
import { draftAttachment, useStore } from './store'

/** The pull requests whose Fix it is on its way, by chat: the card, chip and line can all show it. */
const sending = new Set<string>()

/**
 * Fix its sent, by chat and pull request: when, and the commit the merge card had (Review 3). The
 * merge watcher sees the fix's push up to a minute later, so till then Fix it would send another.
 */
const useSent = create<{ sent: Record<string, { at: number; head?: string }> }>(() => ({ sent: {} }))

/** How long a sent fix holds Fix it back once its reply is done: the watcher's look, and some. */
const SENT_MS = 2 * 60_000

/**
 * Fix it (15.7): the pull request's failed checks, with their failing lines, go into the chat as
 * its next message, as if typed: at once, or after the reply that's running. The chat fixes them
 * in its own folder and pushes, and a merge waiting from 15.6 moves on to that push.
 */
export async function fixIt(chatId: string, folder: string, pr: number, head?: string): Promise<void> {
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
    useSent.setState((s) => ({ sent: { ...s.sent, [key]: { at: Date.now(), ...(head && { head }) } } }))
    // Sent: the "Check failed" line has done its job.
    await api.chats.checksNotice(chatId, 'dismissed')
  } finally {
    sending.delete(key)
  }
}

/**
 * Fix it for a button: one at a time, the button busy while GitHub's logs are read. `sent` while a
 * fix for `on` is in the chat and its push not yet seen (Review 3): the chat is replying, or did in
 * the last two minutes, and the merge card's commit (`head`) hasn't moved since.
 */
export function useFixIt(on?: { chatId: string; pr: number; head?: string }): {
  fixing: boolean
  sent: boolean
  fix: (chatId: string, folder: string, pr: number, head?: string) => void
} {
  const [fixing, setFixing] = useState(false)
  const was = useSent((s) => (on ? s.sent[`${on.chatId}#${on.pr}`] : undefined))
  const busy = useStore((s) => !!on && isBusy(s.statuses[on.chatId]))
  // The send whose two minutes are up: Fix it is back then, without waiting for something else to
  // draw it.
  const [over, setOver] = useState<number | null>(null)
  const at = was?.at
  useEffect(() => {
    if (at === undefined) return
    const timer = setTimeout(() => setOver(at), Math.max(0, at + SENT_MS - Date.now()))
    return () => clearTimeout(timer)
  }, [at])
  const sameHead = !was?.head || !on?.head || was.head === on.head
  const sent = !!was && sameHead && (busy || over !== was.at)
  const fix = (chatId: string, folder: string, pr: number, head?: string): void => {
    if (fixing) return
    setFixing(true)
    reportErrors(fixIt(chatId, folder, pr, head).finally(() => setFixing(false)))
  }
  return { fixing, sent, fix }
}
