import { GitMergeIcon } from 'lucide-react'
import {
  MERGE_METHOD_NAMES,
  mergeActive,
  mergeHeadline,
  placeText,
  type MergeMethod,
  type MergeRequest,
} from '@shared/merges'
import { Button } from '@/components/ui/button'
import { api, reportErrors } from '@/lib/api'
import { useFixIt } from '@/lib/fix-it'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'

/**
 * Merge when green (15.6): a live card above the composer while the chat's merge waits, saying what
 * it waits for, with Cancel. When the repo allows several merge methods and none has been picked,
 * it asks, GitHub's last-used first. Once it ends, the card goes and the transcript has a line.
 * With others ahead of it into the same branch, it says where it is in the line (15.6c). A check
 * it waits for that failed puts Fix it on it (15.7): the fix's push moves the merge on. One that
 * updates its own branch when it falls behind or conflicts says so from the start (15.8b, 15.9b).
 */
export function MergeCard() {
  const chatId = useStore((s) => s.currentChatId)
  const merges = useStore((s) => s.merges)
  const mine = merges.filter((r) => r.chatId === chatId && mergeActive(r))
  if (!mine.length) return null
  return (
    <>
      {mine.map((request, index) => (
        // The method's asked once a repo: on the first card that needs it.
        <Card
          key={request.id}
          request={request}
          ask={!mine.slice(0, index).some((r) => r.repo === request.repo && r.askMethod)}
        />
      ))}
    </>
  )
}

function Card({ request, ask: asks }: { request: MergeRequest; ask: boolean }) {
  const ask = asks ? request.askMethod : undefined
  const methods: MergeMethod[] = ask
    ? [...ask.allowed].sort((a, b) => Number(b === ask.preferred) - Number(a === ask.preferred))
    : []
  const place = placeText(request)
  const { fixing, sent, fix } = useFixIt({ chatId: request.chatId, pr: request.pr, head: request.head })
  return (
    <div
      role="status"
      aria-label={[mergeHeadline(request), place].filter(Boolean).join(', ')}
      className="mx-auto mb-2 flex max-w-reading flex-col gap-1.5 rounded-lg border border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <GitMergeIcon
          className={cn(
            'size-3.5 shrink-0 text-violet-600 dark:text-violet-400',
            request.status !== 'queued' && 'animate-pulse',
          )}
        />
        <span className="min-w-48 flex-1">
          <span className="block text-foreground">{mergeHeadline(request)}</span>
          <span className="block">{[place, request.said].filter(Boolean).join(' · ')}</span>
          {/* 15.8b, 15.9b and 15.10a: said up front, before it ever force-pushes or asks the chat
              to fix. */}
          {(request.updates || request.restacks) && !request.updateStopped && request.status === 'waiting' && (
            <span className="block">
              {request.restacks && request.after
                ? `Restacks its branch onto ${request.base} if #${request.after} is squashed or rebased.${request.fixes ? ' The chat fixes any conflicts.' : ''}`
                : request.fixes
                  ? `Updates its branch from ${request.base} if it falls behind or conflicts. The chat fixes any conflicts.`
                  : `Updates its branch from ${request.base} if it falls behind.`}
            </span>
          )}
        </span>
        <div className="ml-auto flex items-center gap-1">
          {/* A chain's lower one, asked for with the top, isn't this chat's branch to fix. */}
          {!!request.failed?.length && !request.addedFor && (
            <Button
              size="xs"
              variant="outline"
              disabled={fixing || sent}
              title={sent ? 'The chat has the failing lines: this moves on once it pushes its fix' : undefined}
              onClick={() => fix(request.chatId, request.folder, request.pr, request.head)}
            >
              {sent ? 'Fix sent' : 'Fix it'}
            </Button>
          )}
          {request.status === 'waiting' && (
            <Button size="xs" variant="outline" onClick={() => reportErrors(api.merges.cancel(request.id))}>
              Cancel
            </Button>
          )}
        </div>
      </div>
      {methods.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 pl-5.5">
          <span className="mr-1">How should {request.repo} merge?</span>
          {methods.map((method) => (
            <Button
              key={method}
              size="xs"
              variant="outline"
              onClick={() => reportErrors(api.merges.setMethod(request.id, method))}
            >
              {MERGE_METHOD_NAMES[method]}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
