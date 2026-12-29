import { useState } from 'react'
import { api, reportErrors } from './api'
import { useStore } from './store'

/**
 * Fix it (15.7): the pull request's failed checks, with their failing lines, go into the chat as
 * its next message, as if typed: at once, or after the reply that's running. The chat fixes them
 * in its own folder and pushes, and a merge waiting from 15.6 moves on to that push.
 */
export async function fixIt(chatId: string, folder: string, pr: number): Promise<void> {
  const text = await api.folders.fixItMessage(folder, pr)
  useStore.getState().queueMessage(chatId, { text, attachments: [] })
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
