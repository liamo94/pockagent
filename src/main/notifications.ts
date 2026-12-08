import { Notification } from 'electron'
import { messageText } from '@shared/message-parts'
import { spendingWarning, type Spending } from '@shared/spending'
import type { Chat, Message } from '@shared/types'

const shown = new Set<Notification>() // held so they aren't garbage-collected

/** "Your reply is ready", for replies that finish while the window is hidden. */
export function notifyReply(chat: Chat, message: Message, onClick: () => void): void {
  if (!Notification.isSupported()) return
  const notification = new Notification({
    title: chat.title,
    body: message.status === 'error' ? (message.error ?? 'The reply failed.') : messageText(message).slice(0, 200),
  })
  notification.on('click', onClick)
  notification.on('close', () => shown.delete(notification))
  shown.add(notification)
  notification.show()
}

/** A spending warning (core/ai/spending-limit.ts) while the window is hidden. Clicking it opens Usage. */
export function notifySpending(spending: Spending, onClick: () => void): void {
  if (!Notification.isSupported()) return
  const notification = new Notification({
    title: spending.level === 'over' ? 'Spending limit passed' : 'Nearing your spending limit',
    body: spendingWarning(spending),
  })
  notification.on('click', onClick)
  notification.on('close', () => shown.delete(notification))
  shown.add(notification)
  notification.show()
}
