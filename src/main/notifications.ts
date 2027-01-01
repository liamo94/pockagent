import { Notification } from 'electron'
import { messageText } from '@shared/message-parts'
import { spendingWarning, type Spending } from '@shared/spending'
import { checksNoticeText } from '@shared/git'
import { mergeHeadline, type MergeRequest } from '@shared/merges'
import type { Chat, ChecksNotice, Message } from '@shared/types'

const shown = new Set<Notification>() // held so they aren't garbage-collected

/**
 * "Your reply is ready", for replies that finish while the window is hidden. macOS keeps what a
 * notification says in Notification Center, on disk, so a temporary chat's (7.2) says nothing of
 * the chat.
 */
export function notifyReply(chat: Chat, message: Message, onClick: () => void): void {
  if (!Notification.isSupported()) return
  const failed = message.status === 'error'
  const notification = new Notification(
    chat.temporary
      ? { title: 'Temporary chat', body: failed ? 'The reply failed.' : 'Your reply is ready.' }
      : {
          title: chat.title,
          body: failed ? (message.error ?? 'The reply failed.') : messageText(message).slice(0, 200),
        },
  )
  notification.on('click', onClick)
  notification.on('close', () => shown.delete(notification))
  shown.add(notification)
  notification.show()
}

/**
 * A tool waiting for your answer in a chat you aren't looking at (9.1). Clicking it opens the chat,
 * where the card is. It says what the tool is, not what it was given, which can be private.
 */
export function notifyNeedsYou(chat: Chat, toolName: string, onClick: () => void): void {
  if (!Notification.isSupported()) return
  const notification = new Notification({
    title: chat.temporary ? 'Temporary chat' : chat.title,
    body: `Waiting for you: may it use ${toolName}?`,
  })
  notification.on('click', onClick)
  notification.on('close', () => shown.delete(notification))
  shown.add(notification)
  notification.show()
}

/**
 * A reply you aren't looking at (a background task, 9.14) reached its step limit and waits for you
 * to say whether it goes on. Clicking it opens the chat, where the question is.
 */
export function notifyStepLimit(chat: Chat, steps: number, onClick: () => void): void {
  if (!Notification.isSupported()) return
  const notification = new Notification({
    title: chat.temporary ? 'Temporary chat' : chat.title,
    body: `Waiting for you: it’s taken ${steps} steps. Keep going?`,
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

/**
 * A chat's pull request's checks passed, or one that counts failed (15.5), while the window was
 * hidden. Clicking it opens the chat, where the line above the composer says the same.
 */
export function notifyChecks(chat: Chat, pr: number, notice: ChecksNotice, onClick: () => void): void {
  if (!Notification.isSupported()) return
  const notification = new Notification({ title: chat.title, body: checksNoticeText(pr, notice) })
  notification.on('click', onClick)
  notification.on('close', () => shown.delete(notification))
  shown.add(notification)
  notification.show()
}

/** A snoozed chat came back (shared/snooze.ts). Clicking it opens the chat. */
export function notifySnoozeOver(chat: Chat, onClick: () => void): void {
  if (!Notification.isSupported()) return
  const notification = new Notification({ title: chat.title, body: 'Back from snooze.' })
  notification.on('click', onClick)
  notification.on('close', () => shown.delete(notification))
  shown.add(notification)
  notification.show()
}

/** A merge when green ended (15.6) while the window was hidden: merged, cancelled or given up. */
export function notifyMerge(chat: Chat, request: MergeRequest, onClick: () => void): void {
  if (!Notification.isSupported()) return
  const body = request.status === 'merged' ? `${mergeHeadline(request)}.` : `${mergeHeadline(request)}: ${request.said}`
  const notification = new Notification({ title: chat.title, body })
  notification.on('click', onClick)
  notification.on('close', () => shown.delete(notification))
  shown.add(notification)
  notification.show()
}
