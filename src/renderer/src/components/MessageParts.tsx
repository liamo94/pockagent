import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  BotIcon,
  BrainIcon,
  ChevronRightIcon,
  GlobeIcon,
  ImageIcon,
  ImageOffIcon,
  KeyRoundIcon,
  NotebookPenIcon,
  CircleCheckIcon,
  GitBranchIcon,
  MessageSquarePlusIcon,
  ShieldQuestionIcon,
  WrenchIcon,
} from 'lucide-react'
import { formatSeconds, formatTokens } from '@shared/format'
import { formatCost, totalUsage } from '@shared/usage-display'
import { handOffTree, isHandOff, subagentModelName } from '@shared/hand-offs'
import { latestLine } from '@shared/message-parts'
import { foldKey } from '@shared/open-folds'
import type {
  AttachmentMeta,
  MessagePart,
  FolderServersPart,
  ReasoningPart,
  ReplyFormat,
  SignInPart,
  SourcePart,
  StepLimitPart,
  SubagentRun,
  ToolAnswer,
  ToolPart,
  ToolState,
} from '@shared/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { api, reportErrors } from '@/lib/api'
import { editPicture } from '@/lib/attach'
import { typingInComposer, useBusy, useFold, useStore } from '@/lib/store'
import { bringBackStash } from '@/lib/git'
import { cn } from '@/lib/utils'
import { Markdown } from './Markdown'
import { useElapsed } from './Waiting'
import { StructuredReply } from './StructuredReply'
import { ChangesRow, Diff, editDiff } from './Changes'
import { Checklist, PlanCard, QuestionCard, SecretCard } from './HarnessCards'
import { checklistOf } from '@shared/checklist'
import { questionsOf } from '@shared/questions'
import { REQUEST_SECRET_TOOL } from '@shared/secret-request'
import { NeedsHarnessNote } from './NeedsHarness'
import { withoutMarker } from '@shared/needs-harness'
import { withoutLinkMarker } from '@shared/link-project'
import { LinkProjectNote } from './LinkProject'
import { REMEMBER_TOOL, rememberedOf } from '@shared/memory'
import {
  chatActionOf,
  MARK_DONE_TOOL,
  START_CHAT_TOOL,
  switchActionOf,
  USE_WORKTREE_TOOL,
  type ChatAction,
  type SwitchAction,
} from '@shared/chat-tools'
import { MAKE_IMAGE_TOOL, madeImageName, madeImageOf, type MadeImage } from '@shared/made-images'
import { ShownImage } from './ReplyImage'
import { whyNotRun, type ReplyEnding } from '@shared/tool-endings'

/** How the reply ended early, if it did, and its Try again, for tool calls it left unrun (12.23). */
const Ended = createContext<{ ending: ReplyEnding | null; tryAgain?: () => void; tryAgainOn?: string }>({
  ending: null,
})

/**
 * A reply's parts in order: thinking, text, tool calls. See shared/message-parts.ts. Which thoughts
 * and tool calls are open is kept by `messageId` in the store, since the message list can drop the
 * message and draw it again.
 */
export function MessageParts({
  chatId,
  messageId,
  parts,
  streaming,
  waiting = false,
  format,
  ending = null,
  onTryAgain,
  pictures = [],
  editsPictures = false,
}: {
  /** The message's chat, which a tool's card answers in. */
  chatId: string
  messageId: string
  parts: MessagePart[]
  streaming: boolean
  /**
   * Its turn ended with commands still running in the background, which it waits for: nothing is
   * going on in the reply, so no step line (the line under it says what it waits for).
   */
  waiting?: boolean
  /** A structured reply's shape: its text shows as one card (StructuredReply), after any thinking. */
  format?: ReplyFormat | null
  /** How the reply ended early, if it did: its unrun tool calls say why (12.23). */
  ending?: ReplyEnding | null
  /** Writes the reply again, offered under the first tool call it left unrun. */
  onTryAgain?: () => void
  /**
   * Pictures kept with the reply (14.6). One a make_image card shows stays there; any other shows
   * at the end, as when Claude Code made it in a chat without a folder, whose calls don't show.
   */
  pictures?: AttachmentMeta[]
  /** Offers Edit this on a made picture (14.7): only where the chat's composer is, not the quick answer view. */
  editsPictures?: boolean
}) {
  // A worker's chat (hand_off) only shows what it did: its cards are answered in the chat that
  // handed off to it, where they show too.
  const worker = useStore((s) => !!s.chats.find((c) => c.id === chatId)?.handOff)
  if (format) {
    const text = parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('')
    return (
      <div className="flex flex-col gap-2">
        {parts.map((part, i) =>
          part.type === 'reasoning' && (part.text || (streaming && !text) || timed(part)) ? (
            <Reasoning key={i} fold={foldKey(messageId, i)} part={part} active={streaming && !text} />
          ) : // A call waiting for you still asks here, its own or a worker's: nothing else would show it.
          part.type === 'tool' && streaming && !worker && part.state === 'awaiting-approval' ? (
            <WaitingCard key={i} chatId={chatId} part={part} />
          ) : null,
        )}
        {(text || !streaming) && (
          <StructuredReply messageId={messageId} text={text} format={format} streaming={streaming} />
        )}
      </div>
    )
  }
  // A finished reply that used several tools shows them as one row, so its answer isn't buried (9.5).
  // What the model remembered (9.21) stays a chip of its own, with Undo, rather than in the fold.
  // An agent's to-do list (its TodoWrite, Codex's plan) shows once, as its latest checklist.
  // A subagent's calls fold under the hand-off that started it, but for a card waiting for you and
  // a chip of its own. Its to-do list is its own, not the reply's.
  const tree = handOffTree(
    parts,
    (p) =>
      (streaming && !worker && p.state === 'awaiting-approval') ||
      isRemembered(p) ||
      !!actionOf(p) ||
      !!switchOf(p) ||
      !!madeOf(p),
  )
  const lists = parts.flatMap((p, i) =>
    p.type === 'tool' && !tree.folded.has(i) && checklistOf(p.toolName, p.input) ? [i] : [],
  )
  const tools = parts.flatMap((p, i) =>
    p.type === 'tool' &&
    !tree.folded.has(i) &&
    !isRemembered(p) &&
    !actionOf(p) &&
    !switchOf(p) &&
    !madeOf(p) &&
    !lists.includes(i)
      ? [i]
      : [],
  )
  const folded = !streaming && tools.length >= 2
  const shown = new Set(parts.flatMap((p) => (p.type === 'tool' ? [madeOf(p)?.attachmentId] : [])))
  const loose = pictures.filter((a) => a.kind === 'image' && !shown.has(a.id))
  // Not one folded under a hand-off, whose why would be out of sight: the hand-off says it.
  const unrun = streaming
    ? undefined
    : parts.find((p, i) => p.type === 'tool' && !tree.folded.has(i) && whyNotRun(p.state, ending))
  return (
    <Ended value={{ ending, tryAgain: onTryAgain, tryAgainOn: unrun?.type === 'tool' ? unrun.toolCallId : undefined }}>
      <HandOffs.Provider value={{ chatId, messageId, parts, under: tree.under }}>
        {/* data-parts: the reply's own text, whose tables and code can widen (styles.css, 12.23). */}
        <div data-parts className="flex flex-col gap-2">
          {parts.map((part, i) => {
            const last = i === parts.length - 1
            // Under its hand-off.
            if (tree.folded.has(i)) return null
            if (lists.includes(i)) {
              return i === lists.at(-1) && part.type === 'tool' ? (
                <Checklist key={i} items={checklistOf(part.toolName, part.input)!} live={streaming} />
              ) : null
            }
            // Only the tools in the row: a chip or picture of its own still shows.
            if (folded && tools.includes(i)) {
              return i === tools[0] ? <ToolsSummary key={i} messageId={messageId} parts={parts} tools={tools} /> : null
            }
            switch (part.type) {
              case 'text':
                // The markers for 9.17's note and the link-project one are the model's, not yours to read:
                // hidden as they stream. The runner takes a finished one out (and only where it asked).
                return part.text ? (
                  <Markdown
                    key={i}
                    text={withoutMarker(streaming && last ? withoutLinkMarker(part.text).text : part.text)}
                    streaming={streaming && last}
                    messageId={messageId}
                  />
                ) : null
              case 'reasoning':
                // A thought with nothing in it shows while it's the latest thing, "Thinking…", and after
                // if it took a while: "Thought for 12s" (12.13).
                return part.text || (streaming && last) || timed(part) ? (
                  <Reasoning key={i} fold={foldKey(messageId, i)} part={part} active={streaming && last} />
                ) : null
              case 'tool':
                // A call waiting for you asks where it is, while the reply is still running (9.1).
                // A harness's question or plan has a card of its own.
                return streaming && !worker && part.state === 'awaiting-approval' ? (
                  <WaitingCard key={i} chatId={chatId} part={part} />
                ) : isRemembered(part) ? (
                  <RememberedChip key={i} fact={rememberedOf(part.output)!} />
                ) : actionOf(part) ? (
                  <ChatActionChip key={i} action={actionOf(part)!} />
                ) : switchOf(part) ? (
                  <SwitchChip key={i} chatId={chatId} messageId={messageId} action={switchOf(part)!} live={streaming} />
                ) : madeOf(part) ? (
                  <MadeImageCard
                    key={i}
                    fold={foldKey(messageId, i)}
                    made={madeOf(part)!}
                    {...(editsPictures && { editIn: chatId })}
                  />
                ) : (
                  <ToolRow key={i} fold={foldKey(messageId, i)} part={part} live={streaming} />
                )
              case 'source':
                // Listed together at the end (Sources).
                return null
              case 'steer':
                return <SteerNote key={i} text={part.text} />
              case 'step-limit':
                return <StepLimit key={i} part={part} live={streaming} />
              case 'sign-in':
                return <SignInCard key={i} chatId={chatId} part={part} live={streaming} />
              case 'folder-servers':
                return <FolderServersCard key={i} chatId={chatId} part={part} live={streaming} />
              case 'needs-harness':
                return streaming ? null : <NeedsHarnessNote key={i} chatId={chatId} messageId={messageId} />
              case 'link-project':
                return streaming ? null : <LinkProjectNote key={i} chatId={chatId} messageId={messageId} part={part} />
              case 'changes':
                return <ChangesRow key={i} chatId={chatId} messageId={messageId} part={part} live={streaming} />
            }
          })}
          {loose.map((picture) => (
            <KeptPicture key={picture.id} id={picture.id} name={picture.name.replace(/\.\w+$/, '')} />
          ))}
          {streaming && !waiting && tools.length > 0 && <StepLine parts={parts} />}
          <Sources parts={parts} />
          <SearchSuggestions messageId={messageId} />
        </div>
      </HandOffs.Provider>
    </Ended>
  )
}

/** A call's card while it waits for you: a harness's question or plan has one of its own. */
function WaitingCard({ chatId, part }: { chatId: string; part: ToolPart }) {
  if (questionsOf(part.toolName, part.input)) return <QuestionCard chatId={chatId} part={part} />
  if (part.harness && part.toolName === REQUEST_SECRET_TOOL) return <SecretCard chatId={chatId} part={part} />
  if (part.harness && part.toolName === 'ExitPlanMode') return <PlanCard chatId={chatId} part={part} />
  return <ApprovalCard chatId={chatId} part={part} />
}

/** About one row of chips, before the frame has measured itself. */
const SUGGESTIONS_HEIGHT = 52

/**
 * Gemini's Search Suggestions, under a reply that searched: Google's own HTML, unchanged, as its
 * terms ask (docs/PROVIDER-TERMS.md#gemini), in a frame that runs no scripts. A suggestion opens
 * Google in your browser. Only in memory: they aren't saved, so an older reply has none.
 */
function SearchSuggestions({ messageId }: { messageId: string }) {
  const html = useStore((s) => s.searchSuggestions[messageId])
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(SUGGESTIONS_HEIGHT)
  if (!html) return null
  return (
    <iframe
      ref={frame}
      title="Google Search suggestions"
      // Same origin so it can be measured, which is safe without scripts; links open as popups,
      // which the window sends to your browser.
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={suggestionsPage(html)}
      // The body, not the page, which is never shorter than the frame.
      onLoad={() => setHeight(frame.current?.contentDocument?.body.scrollHeight || SUGGESTIONS_HEIGHT)}
      className="block w-full border-0"
      style={{ height }}
    />
  )
}

/** Google's HTML as a page of its own, its links opening outside the frame. */
const suggestionsPage = (html: string): string =>
  '<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light dark">' +
  '<base target="_blank"><style>body{margin:0;background:transparent}</style></head>' +
  `<body>${html}</body></html>`

/** How many sites the Sources row shows before "+3 more". */
const SITES_SHOWN = 6

/**
 * The pages a provider's web search drew on (9.4), at the end of the reply, by site: each site's
 * name once, opening its first page, with its pages on hover. OpenAI can cite a dozen pages of one
 * site, so a site is one chip, and past six sites the rest wait behind "+3 more".
 */
function Sources({ parts }: { parts: MessagePart[] }) {
  const [all, setAll] = useState(false)
  const bySite = new Map<string, SourcePart[]>()
  for (const p of parts)
    if (p.type === 'source') bySite.set(siteOfSource(p), [...(bySite.get(siteOfSource(p)) ?? []), p])
  if (bySite.size === 0) return null
  const sites = [...bySite.entries()]
  const shown = all ? sites : sites.slice(0, SITES_SHOWN)
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      <span>Sources:</span>
      {shown.map(([site, pages]) => (
        <button
          key={site}
          type="button"
          title={pages.map((page) => page.title ?? page.url).join('\n')}
          onClick={() => reportErrors(api.window.openLink(pages[0]!.url))}
          className="rounded-md border bg-card/50 px-1.5 py-0.5 hover:bg-muted active:bg-pressed hover:text-foreground"
        >
          {site}
          {pages.length > 1 && <span className="text-muted-foreground/70"> · {pages.length}</span>}
        </button>
      ))}
      {sites.length > shown.length && (
        <button type="button" className="hover:text-foreground hover:underline" onClick={() => setAll(true)}>
          +{sites.length - shown.length} more
        </button>
      )}
    </div>
  )
}

/**
 * A source's site. Gemini links every source through a Google redirect
 * (`vertexaisearch.cloud.google.com/grounding-api-redirect/…`) and puts the real site in its title.
 */
const siteOfSource = (source: SourcePart): string =>
  source.title && /grounding-api-redirect/.test(source.url) ? source.title : siteName(source.url)

const siteName = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/**
 * A search the provider ran on its side (9.4): "Searched: rust async traits", and what it found
 * when you open it. Nothing to approve: it's the provider's own tool.
 */
function SearchRow({ fold, part, live }: { fold: string; part: ToolPart; live: boolean }) {
  // One whose results never came before the reply ended still ran at the provider.
  const searching = live && part.state === 'running'
  // Anthropic's and OpenAI's carry a query; Gemini's its queries.
  const input = part.input as { query?: unknown; queries?: unknown } | null
  const query = Array.isArray(input?.queries) ? input.queries.join(' · ') : input?.query
  const results = Array.isArray(part.output)
    ? (part.output as { url?: unknown; title?: unknown }[]).filter((r) => typeof r?.url === 'string')
    : []
  return (
    <Fold fold={fold}>
      <summary className={cn(FOLD_ROW, 'items-center')}>
        <ChevronRightIcon className="size-3.5 shrink-0 transition-transform [details[open]>summary_&]:rotate-90" />
        {searching ? <Spinner className="size-3.5 shrink-0" /> : <GlobeIcon className="size-3.5 shrink-0" />}
        <span className="truncate">
          {searching ? 'Searching' : 'Searched'}
          {typeof query === 'string' && query ? `: ${query}` : ' the web'}
        </span>
      </summary>
      <div className={cn(FOLD_BODY, 'selectable space-y-1')}>
        {results.length > 0
          ? results.map((r) => (
              <div key={r.url as string} className="truncate">
                {typeof r.title === 'string' && r.title ? r.title : (r.url as string)}{' '}
                <span className="text-muted-foreground">{siteName(r.url as string)}</span>
              </div>
            ))
          : 'The provider ran this search on its side.'}
        <InToolLog toolCallId={part.toolCallId} />
      </div>
    </Fold>
  )
}

/**
 * How many steps a reply's tools took: the model calls that asked for them, as each call saved. A
 * reply saved before that counts runs of tool calls with the model's words or thinking between.
 */
function stepsOf(parts: MessagePart[]): number {
  // A subagent's calls are its own steps, not the reply's.
  const tools = parts.filter((p): p is ToolPart => p.type === 'tool' && !p.parent)
  if (tools.length > 0 && tools.every((p) => p.step !== undefined)) return new Set(tools.map((p) => p.step)).size
  let steps = 0
  let inTools = false
  for (const p of parts) {
    if (p.type === 'tool' && p.parent) continue
    if (p.type === 'tool') {
      if (!inTools) steps++
      inTools = true
    } else if (p.type !== 'source') inTools = false
  }
  return steps
}

/**
 * While a reply that uses tools runs (9.5): which step it's on and what it's doing, "Step 3 ·
 * reading example.com…". Stop and a message between steps are in the composer.
 */
function StepLine({ parts }: { parts: MessagePart[] }) {
  const tools = parts.filter((p): p is ToolPart => p.type === 'tool')
  const busy = tools.findLast((p) => p.state === 'running' || p.state === 'awaiting-approval' || p.state === 'queued')
  const lastPart = parts.findLast((p) => p.type !== 'source')
  // A sign-in card waiting (9.7) holds the reply as an approval does.
  const signingIn = parts.some((p) => p.type === 'sign-in' && (p.state === 'asking' || p.state === 'signing-in'))
  const doing = busy
    ? busy.state === 'awaiting-approval' || signingIn
      ? 'waiting for you'
      : busy.provider
        ? 'searching'
        : busy.summary
          ? busy.summary.charAt(0).toLowerCase() + busy.summary.slice(1)
          : `using ${busy.toolName}`
    : lastPart?.type === 'reasoning'
      ? 'thinking'
      : lastPart?.type === 'text'
        ? 'writing'
        : 'going on'
  // A step that's started past the last tools counts as the next one.
  const step = stepsOf(parts) + (busy || lastPart?.type === 'tool' ? 0 : 1)
  return (
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Spinner className="size-3" />
      Step {step} · {doing}…
    </div>
  )
}

/** A finished reply's tool calls as one row, "Used 4 tools in 3 steps", opening to each (9.5). */
function ToolsSummary({ messageId, parts, tools }: { messageId: string; parts: MessagePart[]; tools: number[] }) {
  const steps = stepsOf(parts)
  const failed = tools.filter((i) => {
    const p = parts[i]
    // Failed, refused, or never run (the reply stopped first); a subagent by how it ended.
    return p?.type === 'tool' && (p.subagent?.state ? p.subagent.state !== 'completed' : p.state !== 'done')
  }).length
  return (
    // Its own key: the first call's is its row's inside, which would open with it.
    <Fold fold={foldKey(messageId, 'tools')}>
      <summary className={cn(FOLD_ROW, 'items-center')}>
        <ChevronRightIcon className="size-3.5 shrink-0 transition-transform [details[open]>summary_&]:rotate-90" />
        <WrenchIcon className="size-3.5 shrink-0" />
        Used {tools.length} tools in {steps} {steps === 1 ? 'step' : 'steps'}
        {failed > 0 && <span className="ml-auto">{failed} didn’t run</span>}
      </summary>
      <div className="flex flex-col gap-0.5 pl-5">
        {tools.map((i) => {
          const part = parts[i]
          if (part?.type !== 'tool') return null
          return <ToolRow key={i} fold={foldKey(messageId, i)} part={part} live={false} />
        })}
      </div>
    </Fold>
  )
}

/** What you sent between steps (9.5), where the model read it. */
function SteerNote({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-xl bg-brand/10 px-3 py-1.5 text-sm">
        <div className="text-2xs text-muted-foreground">You, between steps</div>
        <div className="selectable whitespace-pre-wrap wrap-anywhere">{text}</div>
      </div>
    </div>
  )
}

/**
 * The chat's folder has a `.mcp.json` adding MCP servers (9.24), which run programs on this Mac:
 * asked once per folder. Once answered, a quiet line.
 */
function FolderServersCard({ chatId, part, live }: { chatId: string; part: FolderServersPart; live: boolean }) {
  const names = part.servers.join(', ')
  const folder = part.folder.split('/').filter(Boolean).at(-1) ?? part.folder
  if (!live || part.state !== 'asking') {
    return (
      <div className="text-xs text-muted-foreground">
        {part.state === 'allowed'
          ? `Using ${folder}’s MCP servers: ${names}.`
          : part.state === 'denied'
            ? `Not using ${folder}’s MCP servers (${names}). Settings → MCP servers can change that.`
            : `Stopped before you said whether to use ${folder}’s MCP servers (${names}). It asks again next time.`}
      </div>
    )
  }
  const answer = (allow: boolean): void => reportErrors(api.messages.answerFolderServers(chatId, allow))
  return (
    <div
      role="group"
      aria-label={`Use ${folder}’s MCP servers?`}
      className="flex flex-col gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/5 px-2.5 py-2 text-xs"
    >
      <div className="flex items-start gap-1.5">
        <ShieldQuestionIcon className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
        <span>
          <span className="font-mono">{folder}/.mcp.json</span> adds MCP servers: {names}. They run programs on this
          Mac. Use them in this project’s chats? Their tools still ask before they run.
        </span>
      </div>
      <div className="flex gap-1.5 pl-5">
        <Button size="sm" onClick={() => answer(true)}>
          Use them
        </Button>
        <Button size="sm" variant="outline" onClick={() => answer(false)}>
          Not in this folder
        </Button>
      </div>
    </div>
  )
}

/**
 * A web MCP server wants you to sign in (9.7), before the reply's first step or when its sign-in ran
 * out: Sign in opens your browser, and the reply carries on once you're in; Skip goes on without it.
 * Once answered, a quiet line.
 */
function SignInCard({ chatId, part, live }: { chatId: string; part: SignInPart; live: boolean }) {
  const answer = (signIn: boolean): void => reportErrors(api.messages.answerSignIn(chatId, part.serverId, signIn))
  if (!live || part.state === 'signed-in' || part.state === 'skipped' || part.state === 'stopped') {
    return (
      <div className="text-xs text-muted-foreground">
        {part.state === 'signed-in'
          ? `Signed in to ${part.server}.`
          : part.state === 'skipped'
            ? `Went on without ${part.server}: not signed in.`
            : `Stopped before signing in to ${part.server}.`}
      </div>
    )
  }
  return (
    <div
      role="group"
      aria-label={`${part.server} needs you to sign in`}
      className="flex flex-col gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/5 px-2.5 py-2 text-xs"
    >
      <div className="flex flex-wrap items-center gap-2">
        <KeyRoundIcon className="size-3.5 text-amber-600 dark:text-amber-400" />
        <span className="flex-1">
          {part.state === 'signing-in'
            ? `Finish signing in to ${part.server} in your browser…`
            : `${part.server} needs you to sign in before the model can use its tools.`}
        </span>
        {part.state === 'signing-in' ? (
          <Spinner className="size-3.5 text-muted-foreground" />
        ) : (
          <>
            <Button size="sm" onClick={() => answer(true)}>
              Sign in
            </Button>
            <Button size="sm" variant="outline" onClick={() => answer(false)}>
              Skip
            </Button>
          </>
        )}
      </div>
      {part.error && <div className="text-destructive">{part.error}</div>}
    </div>
  )
}

/** The step limit's question (9.5): keep going, or stop with what it has. Once answered, a quiet line. */
function StepLimit({ part, live }: { part: StepLimitPart; live: boolean }) {
  const chatId = useStore((s) => s.currentChatId)
  const answer = (yes: boolean): void => {
    if (chatId) reportErrors(api.messages.keepGoing(chatId, yes))
  }
  if (part.state !== 'asking' || !live) {
    return (
      <div className="text-xs text-muted-foreground">
        {part.state === 'kept-going' ? `Kept going after ${part.steps} steps.` : `Stopped after ${part.steps} steps.`}
      </div>
    )
  }
  return (
    <div
      role="group"
      aria-label="Keep going?"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/50 bg-amber-500/5 px-2.5 py-2 text-xs"
    >
      <span className="flex-1">It’s used {part.steps} steps. Keep going, or stop here with what it has?</span>
      <Button size="sm" onClick={() => answer(true)}>
        Keep going
      </Button>
      <Button size="sm" variant="outline" onClick={() => answer(false)}>
        Stop here
      </Button>
    </div>
  )
}

/** A thought kept with nothing in it, for how long it took (partsToSave). */
const timed = (part: ReasoningPart): boolean => !part.text && (part.ms ?? 0) >= 1000

/**
 * Collapsed by default: the answer matters more than how the model got there. While it thinks
 * (12.13), "Thinking…" shimmers, counts the seconds after 3, and shows the thought's newest line
 * under it; after, it says how long it took. A provider that keeps its thinking to itself leaves
 * nothing to open, so that's a plain row.
 */
function Reasoning({ fold, part, active }: { fold: string; part: ReasoningPart; active: boolean }) {
  const seconds = useElapsed(active ? part.startedAt : undefined, 3)
  const latest = active ? latestLine(part.text) : ''
  const label = active ? 'Thinking…' : part.ms !== undefined ? `Thought for ${formatSeconds(part.ms)}` : 'Thought'
  const heading = (
    <>
      <BrainIcon className="size-3.5 shrink-0" />
      <span className={cn(active && 'shimmer')}>{label}</span>
      {seconds !== null && (
        <span aria-hidden className="tabular-nums">
          {formatSeconds(seconds * 1000)}
        </span>
      )}
    </>
  )
  if (!part.text && !active) {
    return (
      <div
        title="The model kept its thinking to itself"
        className="flex items-center gap-1.5 py-1 text-xs text-muted-foreground"
      >
        {/* Where a thought you can open has its chevron, so the icons line up. */}
        <span className="size-3.5 shrink-0" />
        {heading}
        <span className="sr-only">, kept to itself by the model</span>
      </div>
    )
  }
  return (
    <Fold fold={fold}>
      <summary className={cn(FOLD_ROW, 'flex-col gap-0.5')}>
        <span className="flex items-center gap-1.5">
          <ChevronRightIcon className="size-3.5 shrink-0 transition-transform [details[open]>summary_&]:rotate-90" />
          {heading}
        </span>
        {/* Under the label; open, the whole thought shows instead. */}
        {latest && <span className="truncate pl-10 [details[open]>summary_&]:hidden">{latest}</span>}
      </summary>
      <div className={cn(FOLD_BODY, 'selectable whitespace-pre-wrap text-muted-foreground wrap-anywhere')}>
        {part.text}
      </div>
    </Fold>
  )
}

const TOOL_STATE: Record<ToolState, string> = {
  queued: 'Waiting to run',
  'awaiting-approval': 'Waiting for you',
  running: 'Running',
  done: 'Done',
  error: 'Failed',
  denied: 'Not allowed',
}

/** The plan a harness showed you (Claude Code's ExitPlanMode), or null. */
const planOf = (part: ToolPart): string | null => {
  const plan = part.toolName === 'ExitPlanMode' ? (part.input as { plan?: unknown } | null)?.plan : undefined
  return typeof plan === 'string' && plan.trim() ? plan : null
}

const pretty = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value, null, 2))

/**
 * What a call's state says once its reply has ended: one that was waiting never ran, and one that
 * was running was cut off. The state itself stays, so later requests say it was interrupted.
 */
const ENDED_STATE: Partial<Record<ToolState, string>> = {
  queued: 'Didn’t run',
  'awaiting-approval': 'Didn’t run',
  running: 'Interrupted',
}

/** One tool call's row: a hand-off with its subagent, a provider's search, or a call. */
function ToolRow({ fold, part, live }: { fold: string; part: ToolPart; live: boolean }) {
  if (isHandOff(part)) return <HandOffCall fold={fold} part={part} live={live} />
  if (part.provider) return <SearchRow fold={fold} part={part} live={live} />
  return <ToolCall fold={fold} part={part} live={live} />
}

/** The reply's parts and which calls fold under each hand-off, for HandOffCall (shared/hand-offs.ts). */
const HandOffs = createContext<{
  chatId: string
  messageId: string
  parts: MessagePart[]
  under: Map<string, number[]>
}>({
  chatId: '',
  messageId: '',
  parts: [],
  under: new Map(),
})

const SUBAGENT_STATE: Record<NonNullable<SubagentRun['state']>, string> = {
  queued: 'Waiting its turn',
  running: 'Running',
  completed: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
}

/**
 * A hand-off (Claude Code's Agent tool, or hand_off on a model on your keys) with the subagent it
 * started folded under it: its model, how long it's taken, its cost (a worker's) or tokens and its
 * tool calls, and while it runs, a line on what it's doing and Stop for that one. Opened: its
 * brief, its calls, its answer, and a worker's chat to open.
 */
function HandOffCall({ fold, part, live }: { fold: string; part: ToolPart; live: boolean }) {
  const { chatId, messageId, parts, under } = useContext(HandOffs)
  const [stopping, setStopping] = useState(false)
  const sub = part.subagent ?? {}
  const calls = (under.get(part.toolCallId) ?? []).flatMap((i) => {
    const p = parts[i]
    return p?.type === 'tool' ? [{ i, part: p }] : []
  })
  // Running in the background, it carries on after its call came back.
  const running = live && (sub.state ? sub.state === 'running' : part.state === 'running' || !!sub.background)
  const seconds = useElapsed(running ? sub.startedAt : undefined, 1)
  const time = running
    ? seconds === null
      ? null
      : formatSeconds(seconds * 1000)
    : sub.ms
      ? formatSeconds(sub.ms)
      : null
  const tools = sub.tools ?? calls.length
  const model = sub.model && subagentModelName(sub.model)
  // A worker on your keys has a price; Claude Code's subagents only count tokens.
  const cost = sub.usage ? totalUsage([sub.usage]).cost : null
  const spent = cost !== null ? formatCost(cost) : null
  const label = running
    ? null
    : sub.state
      ? SUBAGENT_STATE[sub.state]
      : (!live && ENDED_STATE[part.state]) || TOOL_STATE[part.state]
  // The row keeps room for what it was asked: its model, time and cost there, the rest inside.
  const meta = [model, time, spent, label].filter(Boolean).join(' · ')
  const counts = [
    spent,
    sub.tokens ? `${formatTokens(sub.tokens)} tokens` : null,
    tools ? `${tools} tool ${tools === 1 ? 'call' : 'calls'}` : null,
  ].filter(Boolean)
  // What it's doing: the line its model writes, or else its latest call.
  const busy = calls.findLast((c) => c.part.state === 'running' || c.part.state === 'awaiting-approval')?.part
  const doing = sub.progress ?? busy?.summary
  // hand_off's `brief`, Claude Code's `prompt`.
  const input = part.input as { prompt?: unknown; brief?: unknown } | null
  const brief = input?.brief ?? input?.prompt
  // Its answer, not the note a background one's call came back with.
  const answer = sub.answer ?? (sub.background ? undefined : part.output)
  return (
    <WithWhy part={part} live={live}>
      <div className="flex flex-col gap-0.5">
        <Fold fold={fold}>
          <summary className={cn(FOLD_ROW, 'items-center')}>
            <ChevronRightIcon className="size-3.5 shrink-0 transition-transform [details[open]>summary_&]:rotate-90" />
            {running ? <Spinner className="size-3.5 shrink-0" /> : <BotIcon className="size-3.5 shrink-0" />}
            <span className="min-w-0 truncate" title={part.toolName}>
              {part.summary ?? 'Hand off'}
            </span>
            {meta && (
              <span
                className={cn(
                  'ml-auto shrink-0 tabular-nums',
                  (sub.state === 'failed' || (!sub.state && part.state === 'error')) && 'text-destructive',
                )}
                title={[model && `Its model: ${model}`, ...counts].filter(Boolean).join(' · ') || undefined}
              >
                {meta}
              </span>
            )}
          </summary>
          <div className={cn(FOLD_BODY, 'selectable space-y-2')}>
            {(model || counts.length > 0 || sub.chatId) && (
              <div className="flex items-center gap-2 text-muted-foreground">
                <span className="min-w-0 flex-1">{[model, ...counts].filter(Boolean).join(' · ')}</span>
                {sub.chatId && (
                  <Button
                    size="xs"
                    variant="ghost"
                    title="The worker’s own chat, with everything it did"
                    onClick={() => void useStore.getState().openChat(sub.chatId!)}
                  >
                    Open its chat
                  </Button>
                )}
              </div>
            )}
            {typeof brief === 'string' && brief.trim() && (
              <div className="space-y-0.5">
                <div className="text-muted-foreground">Its brief</div>
                <p className="whitespace-pre-wrap">{brief.trim()}</p>
              </div>
            )}
            {calls.length > 0 && (
              <div className="-mx-1 flex flex-col gap-0.5">
                {calls.map(({ i, part: call }) => (
                  <ToolRow key={i} fold={foldKey(messageId, i)} part={call} live={live} />
                ))}
              </div>
            )}
            {part.error && <pre className="font-mono whitespace-pre-wrap text-destructive">{part.error}</pre>}
            {answer !== undefined && (
              <div className="space-y-0.5">
                <div className="text-muted-foreground">Its answer</div>
                <pre className="font-mono whitespace-pre-wrap wrap-anywhere text-muted-foreground">
                  {pretty(answer)}
                </pre>
              </div>
            )}
            <InToolLog toolCallId={part.toolCallId} />
          </div>
        </Fold>
        {running && (doing || sub.stoppable) && (
          <div className="flex min-h-6 items-center gap-2 pl-5 text-xs text-muted-foreground">
            <span className="min-w-0 flex-1 truncate" title={doing}>
              {doing && `${doing.replace(/[.…]+$/, '')}…`}
            </span>
            {sub.stoppable && (
              <Button
                size="xs"
                variant="ghost"
                disabled={stopping}
                title="Stop this subagent; the reply carries on without it"
                onClick={() => {
                  setStopping(true)
                  // It had ended already: nothing to wait for.
                  reportErrors(
                    api.messages.stopSubagent(chatId, part.toolCallId).then((stopped) => stopped || setStopping(false)),
                  )
                }}
              >
                {stopping ? 'Stopping…' : 'Stop'}
              </Button>
            )}
          </div>
        )}
      </div>
    </WithWhy>
  )
}

/** Under a call that didn't run or finish, why, and on the first one, what to do (12.23). */
function WithWhy({ part, live, children }: { part: ToolPart; live: boolean; children: ReactNode }) {
  const { ending, tryAgain, tryAgainOn } = useContext(Ended)
  const why = live ? null : whyNotRun(part.state, ending)
  if (!why) return children
  return (
    <div className="flex flex-col gap-1">
      {children}
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1">{why}</span>
        {tryAgain && tryAgainOn === part.toolCallId && (
          <Button size="xs" variant="outline" onClick={tryAgain} title="Write this reply again, keeping this one">
            Try again
          </Button>
        )}
      </div>
    </div>
  )
}

function ToolCall({ fold, part, live }: { fold: string; part: ToolPart; live: boolean }) {
  const label = (!live && ENDED_STATE[part.state]) || TOOL_STATE[part.state]
  const call = (
    <Fold fold={fold}>
      <summary className={cn(FOLD_ROW, 'items-center')}>
        <ChevronRightIcon className="size-3.5 shrink-0 transition-transform [details[open]>summary_&]:rotate-90" />
        {part.state === 'running' && live ? (
          <Spinner className="size-3.5 shrink-0" />
        ) : (
          <WrenchIcon className="size-3.5 shrink-0" />
        )}
        {/* Claude Code's calls (9.12) say what they do: "Edit src/app.ts", "Run `pnpm test`". */}
        {part.harness && part.summary ? (
          <span className="min-w-0 truncate" title={part.toolName}>
            {part.summary}
          </span>
        ) : (
          <span className="font-mono">{part.toolName}</span>
        )}
        <span className={cn('ml-auto shrink-0', part.state === 'error' && 'text-destructive')}>{label}</span>
      </summary>
      {/* A long path or link breaks where it has to, rather than running past the card. */}
      <div className={cn(FOLD_BODY, 'selectable space-y-2 font-mono wrap-anywhere')}>
        {/* Claude Code's edits show as the lines they change (9.16). */}
        {part.harness && planOf(part) !== null ? (
          // Its plan, as you read it on its card.
          <div className="font-sans text-sm">
            <Markdown text={planOf(part)!} streaming={false} messageId={part.toolCallId} />
          </div>
        ) : questionsOf(part.toolName, part.input) ? (
          // Its questions, as asked; your answers are its output below.
          <ul className="space-y-0.5 font-sans">
            {questionsOf(part.toolName, part.input)!.map((q) => (
              <li key={q.id}>{q.question}</li>
            ))}
          </ul>
        ) : part.harness && editDiff(part) !== null ? (
          <div className="-mx-3">
            <Diff text={editDiff(part)!} />
          </div>
        ) : codeOf(part) !== null ? (
          // Code it ran in the sandbox (9.11), as code.
          <pre className="overflow-x-auto rounded-sm bg-muted/50 px-2 py-1.5 whitespace-pre">{codeOf(part)}</pre>
        ) : (
          <pre className="whitespace-pre-wrap">{pretty(part.input)}</pre>
        )}
        {part.reason && <div className="whitespace-pre-wrap text-muted-foreground">You said: {part.reason}</div>}
        {part.error && <pre className="whitespace-pre-wrap text-destructive">{part.error}</pre>}
        {part.output !== undefined && (
          <pre className="whitespace-pre-wrap text-muted-foreground">{pretty(part.output)}</pre>
        )}
        <InToolLog toolCallId={part.toolCallId} />
      </div>
    </Fold>
  )
  return (
    <WithWhy part={part} live={live}>
      {call}
    </WithWhy>
  )
}

/** Opens the tool log at this call (9.3): who let it run, when, and how long it took. */
function InToolLog({ toolCallId }: { toolCallId: string }) {
  const chatId = useStore((s) => s.currentChatId)
  if (!chatId) return null
  return (
    <button
      type="button"
      className="font-sans text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
      onClick={() => useStore.getState().openToolLog({ chatId, toolCallId })}
    >
      In the tool log
    </button>
  )
}

/**
 * A tool call asking before it runs (9.1): what it wants to do, and your answer. ↩ allows it once
 * (Allow once has focus), Esc says no. Deny with a reason, or ⌥-click Deny, opens a field whose text
 * the model is told, so it can try another way. The reply waits here until you answer or stop it.
 */
function ApprovalCard({ chatId, part }: { chatId: string; part: ToolPart }) {
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [sent, setSent] = useState(false)
  // ↩ allows it, from the card, without reaching for the mouse: focused once, when it appears.
  const allowRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (allowRef.current) focusUnlessTyping(allowRef.current)
  }, [])
  const answer = (choice: ToolAnswer): void => {
    if (sent) return
    setSent(true)
    // Answered elsewhere or stopped meanwhile: the card goes as the call moves on, either way.
    reportErrors(api.tools.answer(chatId, part.toolCallId, choice))
  }
  const deny = (): void => answer({ deny: true, ...(reason.trim() && { reason: reason.trim() }) })
  return (
    <div
      role="group"
      aria-label={`${part.toolName} is waiting for your answer`}
      className="rounded-lg border border-amber-500/50 bg-amber-500/5 text-xs"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        if (asking) setAsking(false)
        else deny()
      }}
    >
      <div className="flex items-center gap-1.5 px-2.5 py-1.5">
        <ShieldQuestionIcon className="size-3.5 text-amber-600 dark:text-amber-400" />
        <span>
          {part.summary ? (
            <>The model wants to {part.summary.charAt(0).toLowerCase() + part.summary.slice(1)}</>
          ) : (
            <>
              The model wants to use <span className="font-mono">{part.toolName}</span>
            </>
          )}
        </span>
      </div>
      {part.readsSecret && (
        <div className="border-t px-2.5 py-1.5 text-muted-foreground">
          It could read a secret you gave. Check it only uses it where it needs it: a command that prints it would show
          it to the model.
        </div>
      )}
      {part.askedAgain && (
        // 9.19: what a tool brought back could have asked for this call, so allowed isn't enough.
        <div className="border-t px-2.5 py-1.5 text-muted-foreground">
          {part.toolName === REMEMBER_TOOL
            ? 'It saves to your memory without asking, but this reply has read text from outside since, which could have asked for this. What you keep goes into every chat.'
            : 'You allowed it, but this reply has read text from outside since, which could have asked for this.'}
        </div>
      )}
      {/* An edit Claude Code asks about shows as the lines it changes, what you're saying yes to. */}
      {part.harness && editDiff(part) !== null ? (
        <div className="border-t">
          <Diff text={editDiff(part)!} />
        </div>
      ) : (
        <pre className="selectable max-h-40 overflow-auto border-t px-3 py-2 font-mono whitespace-pre-wrap wrap-anywhere">
          {pretty(part.input)}
        </pre>
      )}
      {asking ? (
        <form
          className="flex gap-1.5 border-t px-2.5 py-2"
          onSubmit={(e) => {
            e.preventDefault()
            deny()
          }}
        >
          <Input
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Why not? The model is told."
            aria-label="Why you said no"
            className="h-control-sm text-xs"
          />
          <Button type="submit" size="sm" variant="outline" disabled={sent}>
            Deny
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5 border-t px-2.5 py-2">
          <Button size="sm" disabled={sent} ref={allowRef} onClick={() => answer({ allow: 'once' })}>
            Allow once
          </Button>
          {!part.askedAgain && !part.readsSecret && !part.asksEachTime && (
            <Button size="sm" variant="outline" disabled={sent} onClick={() => answer({ allow: 'chat' })}>
              {/* A command allowed only as written (9.12) is too long to name on the button. */}
              {part.scope
                ? (part.toolName === 'Bash' || part.toolName === 'shell') && /[\s;&|]/.test(part.scope)
                  ? 'Allow this command in this chat'
                  : `Allow ${part.scope} in this chat`
                : 'Allow in this chat'}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={sent}
            title="⌥-click to say why"
            onClick={(e) => (e.altKey ? setAsking(true) : deny())}
          >
            Deny
          </Button>
          <button
            type="button"
            className="ml-auto text-muted-foreground underline-offset-2 hover:underline"
            disabled={sent}
            onClick={() => setAsking(true)}
          >
            Deny with a reason…
          </button>
        </div>
      )}
    </div>
  )
}

/** Takes focus for the card, unless you're in the middle of typing a message. */
function focusUnlessTyping(button: HTMLButtonElement): void {
  const active = document.activeElement
  const typing = (active instanceof HTMLTextAreaElement && active.value.trim() !== '') || typingInComposer(active)
  if (!typing && active !== button) button.focus({ preventScroll: true })
}

/** A `<details>` whose open state is kept in the store under `fold`. */
/**
 * Tool calls, thoughts and searches are quiet grey lines, not cards (Liam, 26 December 2026): they
 * are how the reply got there, not the reply. A card with a border is kept for what needs you.
 */
const FOLD_ROW = 'flex cursor-pointer gap-1.5 py-1 text-muted-foreground select-none hover:text-foreground'
/** What a row opens to: indented under its icon, on a faint panel so it reads as one block. */
const FOLD_BODY = 'mt-0.5 ml-5 rounded-md bg-muted/40 px-3 py-2'

function Fold({ fold, children }: { fold: string; children: ReactNode }) {
  const [open, setOpen] = useFold(fold)
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="group/fold text-xs">
      {children}
    </details>
  )
}

/** A remember call that saved a fact (9.21): shown as a chip, not a tool row. */
const isRemembered = (part: MessagePart): boolean =>
  part.type === 'tool' && part.toolName === REMEMBER_TOOL && part.state === 'done' && !!rememberedOf(part.output)

/**
 * What the model saved to your memory (9.21): "Remembered: …", with Undo, which takes it out of
 * memory again. Settings → Memory has it too.
 */
function RememberedChip({ fact }: { fact: string }) {
  const [gone, setGone] = useState(false)
  const undo = (): void =>
    reportErrors(
      (async () => {
        const memory = (await api.memory.list()).find((m) => m.text === fact)
        if (memory) await api.memory.delete(memory.id)
        setGone(true)
      })(),
    )
  return (
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <NotebookPenIcon className="size-3.5 shrink-0" />
      <span className="min-w-0 truncate" title={fact}>
        {gone ? 'Not remembered: ' : 'Remembered: '}
        <span className={cn('text-foreground', gone && 'line-through')}>{fact}</span>
      </span>
      {!gone && (
        <button
          type="button"
          className="shrink-0 underline-offset-2 hover:text-foreground hover:underline"
          onClick={undo}
        >
          Undo
        </button>
      )}
    </div>
  )
}

/** What a start_chat or mark_chat_done call did, once it's done: shown as a chip, not a tool row. */
// By name: any tool's output could look like one, and its Undo deletes or moves a chat.
const actionOf = (part: MessagePart): ChatAction | null =>
  part.type === 'tool' &&
  part.state === 'done' &&
  (part.toolName === START_CHAT_TOOL || part.toolName === MARK_DONE_TOOL)
    ? chatActionOf(part.output)
    : null

/**
 * What the model did to your chats (core/ai/tools/chat-tools.ts): "Started “…” in the background"
 * with Open, or "Marked “…” done", each with Undo. Undoing a start stops that chat and deletes it.
 */
function ChatActionChip({ action }: { action: ChatAction }) {
  const [undone, setUndone] = useState(false)
  // Its title as it is now: a started chat names itself once its reply is under way.
  const title = useStore((s) => s.chats.find((c) => c.id === action.chatId)?.title) ?? action.title
  const exists = useStore((s) => s.chats.some((c) => c.id === action.chatId))
  const undo = (): void =>
    reportErrors(
      (async () => {
        if (action.action === 'started') {
          // Not waited on any more first, so deleting it doesn't wake this chat with the news.
          await api.carryOns.forget(action.chatId)
          await api.messages.stop(action.chatId)
          await api.chats.delete(action.chatId)
        } else if (action.action === 'done') await api.chats.unarchive(action.chatId)
        else await api.chats.archive(action.chatId)
        setUndone(true)
      })(),
    )
  // Undone, it says what it did struck through, then Undone (Not started, for a chat it deleted).
  const said =
    action.action === 'started'
      ? { before: 'Started ', after: ' in the background' }
      : { before: 'Marked ', after: action.action === 'done' ? ' done' : ' not done' }
  return (
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
      {action.action === 'started' ? (
        <MessageSquarePlusIcon className="size-3.5 shrink-0" />
      ) : (
        <CircleCheckIcon className="size-3.5 shrink-0" />
      )}
      <span className={cn('min-w-0 truncate', undone && 'line-through')} title={title}>
        {said.before}
        <span className="text-foreground">“{title}”</span>
        {said.after}
      </span>
      {undone && <span className="shrink-0">{action.action === 'started' ? 'Not started' : 'Undone'}</span>}
      {action.action === 'started' && !undone && exists && (
        <button
          type="button"
          className="shrink-0 underline-offset-2 hover:text-foreground hover:underline"
          onClick={() => void useStore.getState().openChat(action.chatId)}
        >
          Open
        </button>
      )}
      {!undone && (action.action !== 'started' || exists) && (
        <button
          type="button"
          className="shrink-0 underline-offset-2 hover:text-foreground hover:underline"
          onClick={undo}
        >
          Undo
        </button>
      )}
    </div>
  )
}

/** What a use_worktree call did (15.11), once it's done: a chip, not a tool row. */
const switchOf = (part: MessagePart): SwitchAction | null =>
  part.type === 'tool' && part.state === 'done' && part.toolName === USE_WORKTREE_TOOL
    ? switchActionOf(part.output)
    : null

/**
 * The chat moving to another branch or pull request (15.11): "Switching to feature-x (#512) when
 * this reply ends", then "Switched to … from …" with Back, or why it didn't.
 */
function SwitchChip({
  chatId,
  messageId,
  action,
  live,
}: {
  chatId?: string
  messageId?: string
  action: SwitchAction
  live: boolean
}) {
  const back = (): void => {
    if (chatId && messageId) reportErrors(api.chats.switchBack(chatId, messageId))
  }
  // The reply ended and the chat is still busy: the switch is going on (a setup command can take
  // minutes), not over (15.11 review).
  const busy = useBusy(chatId)
  const [broughtBack, setBroughtBack] = useState(false)
  const kept = action.kept
  const said =
    action.action === 'switching'
      ? live
        ? `Switching to ${action.to} when this reply ends`
        : busy
          ? `Switching to ${action.to}…`
          : `Didn’t switch to ${action.to}`
      : action.action === 'switched'
        ? `Switched to ${action.to}${action.fromWords ? ` from ${action.fromWords}` : ''}`
        : action.action === 'back'
          ? `Back ${action.fromWords === 'the project folder' ? 'in' : 'on'} ${action.fromWords ?? 'where it was'}, from ${action.to}`
          : action.action === 'replaced'
            ? `Not switched to ${action.to}: a later call replaced it`
            : `Didn’t switch to ${action.to}`
  return (
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <GitBranchIcon className="size-3.5 shrink-0" />
      <span
        className={cn('min-w-0 truncate', action.action === 'replaced' && 'line-through')}
        title={action.reason ? `${said}: ${action.reason}` : said}
      >
        {said}
        {action.action === 'not-switched' && action.reason ? `: ${action.reason}` : ''}
      </span>
      {action.action === 'switched' && !live && chatId && messageId && (
        <button
          type="button"
          className="shrink-0 underline-offset-2 hover:text-foreground hover:underline"
          onClick={back}
        >
          Back
        </button>
      )}
      {/* Changes stashed earlier on the branch it landed on (15.10b), offered back. */}
      {kept && !broughtBack && (action.action === 'switched' || action.action === 'back') && (
        <button
          type="button"
          className="shrink-0 underline-offset-2 hover:text-foreground hover:underline"
          title={`Changes to ${kept.files === 1 ? '1 file' : `${kept.files} files`} you stashed on ${kept.branch}`}
          onClick={() => {
            setBroughtBack(true)
            bringBackStash(kept.folder, kept)
          }}
        >
          Bring back stashed changes
        </button>
      )}
    </div>
  )
}

/** The picture a make_image call made (14.6), once it's made: shown as the picture, not a tool row. */
// By name, as any tool's output could look like one.
const madeOf = (part: MessagePart): MadeImage | null =>
  part.type === 'tool' && part.state === 'done' && part.toolName === MAKE_IMAGE_TOOL ? madeImageOf(part.output) : null

/**
 * A picture the model made (14.6): the picture, with Copy and Save, then which model drew it and
 * the prompt the chat model wrote for it, folded, so you can see how your words were put.
 */
function MadeImageCard({ fold, made, editIn }: { fold: string; made: MadeImage; editIn?: string }) {
  const [open, setOpen] = useFold(fold)
  return (
    <div className="flex flex-col items-start gap-1.5">
      <KeptPicture
        id={made.attachmentId}
        name={madeImageName(made.prompt)}
        alt={made.prompt}
        {...(editIn && { editIn })}
      />
      <details
        open={open}
        onToggle={(e) => setOpen(e.currentTarget.open)}
        // Below Copy and Save, which hang under the picture on hover.
        className="group/fold mt-6 max-w-full text-xs text-muted-foreground"
      >
        <summary className="flex cursor-pointer list-none items-center gap-1 hover:text-foreground [&::-webkit-details-marker]:hidden">
          <ImageIcon className="size-3.5 shrink-0" />
          {made.editedFrom ? 'Changed' : 'Made'} with {made.model}
          <ChevronRightIcon className="size-3 shrink-0 transition-transform [details[open]>summary_&]:rotate-90" />
        </summary>
        <div className="mt-1.5 flex flex-col gap-1.5 rounded-md border bg-card/50 p-2 text-foreground">
          <p>
            <span className="text-muted-foreground">Prompt: </span>
            <span className="whitespace-pre-wrap select-text">{made.prompt}</span>
          </p>
          {made.revisedPrompt && made.revisedPrompt !== made.prompt && (
            <p>
              <span className="text-muted-foreground">{made.model} rewrote it: </span>
              <span className="whitespace-pre-wrap select-text">{made.revisedPrompt}</span>
            </p>
          )}
        </div>
      </details>
    </div>
  )
}

/** A picture kept with the reply, by its attachment's ID, with Copy and Save. */
function KeptPicture({
  id,
  name,
  alt = name,
  editIn,
}: {
  id: string
  name: string
  alt?: string
  /** The chat whose composer Edit this (14.7) attaches it to: offered on a picture a model made. */
  editIn?: string
}) {
  const [failed, setFailed] = useState(false)
  // One blob: copy of its bytes for Copy and enlarging, let go with the picture (Review 2: each
  // click made one that was never let go).
  const blob = useRef<Promise<string> | null>(null)
  useEffect(
    () => () => {
      void blob.current?.then(
        (address) => URL.revokeObjectURL(address),
        () => {},
      )
      blob.current = null
    },
    [id],
  )
  const url = `pockagent-attachment://${id}`
  // The window can show the address but not fetch it (a file:// page can't fetch another scheme).
  const bytes = async (): Promise<{ mediaType: string; data: Uint8Array }> => {
    const kept = await api.images.kept(id)
    if (!kept) throw new Error('The picture is gone.')
    return kept
  }
  // Copy draws it on a canvas, which a pockagent-attachment:// image would taint, so a copy of its bytes.
  const address = (): Promise<string> => {
    blob.current ??= bytes().then(({ mediaType, data }) =>
      URL.createObjectURL(new Blob([data as BlobPart], { type: mediaType })),
    )
    // A failed read is tried again next time.
    blob.current.catch(() => (blob.current = null))
    return blob.current
  }
  // Its chat's attachments were cleared (Keep chats), or the reply was deleted and brought back.
  return failed ? (
    <span className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs text-muted-foreground">
      <ImageOffIcon className="size-3.5" /> The picture is gone
    </span>
  ) : (
    <ShownImage
      display={url}
      alt={alt}
      label={name}
      fileName={name}
      bytes={bytes}
      address={address}
      onError={() => setFailed(true)}
      {...(editIn && {
        onEdit: () =>
          reportErrors(
            bytes().then(({ mediaType, data }) => {
              const extension = mediaType.split('/')[1]?.replace('jpeg', 'jpg') ?? 'png'
              return editPicture(editIn, { name: `${name}.${extension}`, mediaType, data })
            }),
          ),
      })}
    />
  )
}

/** The program a run_code call ran (9.11), or null for any other call. */
function codeOf(part: ToolPart): string | null {
  if (part.toolName !== 'run_code') return null
  const code = (part.input as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : null
}
