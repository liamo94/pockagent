import { useEffect, useEffectEvent, useRef, useState, type DragEvent, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import {
  ArrowUpIcon,
  BracesIcon,
  CameraIcon,
  ClipboardIcon,
  ClockIcon,
  CopyIcon,
  FileCodeIcon,
  FolderPlusIcon,
  GlobeIcon,
  PaperclipIcon,
  HistoryIcon,
  PencilIcon,
  PlusIcon,
  ReplaceIcon,
  SquareIcon,
  TerminalIcon,
  TextSelectIcon,
  XIcon,
  ListChecksIcon,
  SparklesIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import { startInBackground } from '@/lib/ask'
import { pinsLevel, seesImages } from '@shared/capabilities'
import { chipLabel, chipOffer } from '@shared/clipboard-chip'
import { arrowEdit, backspaceEdit, enterEdit, indentEdit, type ComposerEdit } from '@shared/composer-code'
import { isBrowsing, stepHistory, takesArrow, type HistoryBrowse, type HistoryStep } from '@shared/message-history'
import {
  findMentions,
  folderName,
  mayHoldSecrets,
  mentionBefore,
  mentionsWith,
  renameMentions,
  shortPath,
  splitMentions,
  type Mention,
} from '@shared/folders'
import { chatMentionRanges } from '@shared/chat-mentions'
import { linkedLines, pathAndLines, pastedLines, rangeLabel } from '@shared/linked-lines'
import { commandLine } from '@shared/shell-commands'
import { namedTranscript } from '@shared/audio'
import { documentType } from '@shared/documents'
import { currentFolder } from '@shared/command-context'
import type { SkillInfo } from '@shared/skills'
import { skillBefore, skillsNamed, writtenSkill } from '@shared/skill-mentions'
import { fillCommand, typedCommand } from '@shared/plugins'
import { oneLine } from '@shared/format'
import { rememberedFact } from '@shared/memory'
import { isWebUrl, siteOf } from '@shared/pages'
import { pastedChatId } from '@shared/deep-link'
import { pdfPageLimit, pdfsGoing } from '@shared/pdf'
import {
  pluginCommands,
  slashBuiltin,
  slashItems,
  slashPickKey,
  slashQuery,
  slashSections,
  slashTitle,
  slashUnavailable,
  takesText,
  typedGoesElsewhere,
  type SlashCommand,
  type SlashHeading,
  type SlashItem,
} from '@shared/slash-commands'
import { commandContext, currentFilesFolder } from '@shared/command-context'
import { isReviewKind, reviewWay, type ReviewKind } from '@shared/review'
import { useGit } from '@/lib/git'
import { frecency } from '@shared/frecency'
import { useShallow } from 'zustand/react/shallow'
import { searchOver } from '@shared/retrieval'
import { composerCount, estimateDraft } from '@shared/token-estimate'
import type { AttachmentKind, ChatLink, HarnessCommand, PdfInfo, ToolAnswer, ToolPart } from '@shared/types'
import { questionsOf } from '@shared/questions'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { api, reportErrors } from '@/lib/api'
import { attachmentActions, type AttachmentActions } from '@/lib/attachment-actions'
import {
  addAudio,
  addFiles,
  addVideo,
  addLink,
  attachClipboard,
  describeDraftImage,
  labelDraftSpeakers,
  readDraftWithApp,
  stopWaiting,
} from '@/lib/attach'
import { attachLines, attachPath, dropAttachments, freshenDraft, mentionWriter, sentAttachments } from '@/lib/folders'
import { linkChat, relinkChat } from '@/lib/link-chat'
import { runInShell } from '@/lib/shell'
import type { DrawnMention, MentionLink } from './composer-mentions'
import { ComposerEditor, type ComposerKey } from './ComposerEditor'
import { MentionMenu, mentionOptionId, useMentionMenu } from './MentionMenu'
import { SkillMenu, skillOptionId, useSkillMenu } from './SkillMenu'
import { attachSkill, openSkillFile } from '@/lib/skill-mentions'
import { declinedSkill, declineSkills, forgetPastedSkills, markPastedSkills, pastedSkill } from '@/lib/pasted-skills'
import { replaceSelection, runCommand, useShortcutHint } from '@/lib/commands'
import { runSlash } from '@/lib/slash-run'
import { maskDraft, secretsIn, sendSignature, useSecretsStop } from '@/lib/secrets'
import { formatShortcut, modelName, sameModel } from '@/lib/format'
import { HARNESSES } from '@shared/needs-harness'
import { providerKind } from '@shared/accounts'
import {
  composerElement,
  composerRef,
  type ComposerInput,
  undoNextChange,
  copyDraftAttachments,
  revokeUrls,
  useCanDescribe,
  useCurrentChat,
  useCurrentModel,
  useCurrentModelInfo,
  useDraft,
  useQueued,
  useStore,
  type Draft,
  type DraftAttachment,
} from '@/lib/store'
import { chipMotion, useListMotion } from '@/lib/motion'
import { cn } from '@/lib/utils'
import { AttachmentChip, FolderChip, type PdfSending } from './AttachmentChip'
import { MicButton } from './MicButton'
import { ColdCacheNote } from './ColdCacheNote'
import { AlongsideNote } from './AlongsideNote'
import { KeptWorktreeNote } from './KeptWorktreeNote'
import { MergedNote } from './MergedNote'
import { MergeCard } from './MergeCard'
import { ChecksNote } from './ChecksNote'
import { ContextWarning } from './ContextWarning'
import { PinnedStrip } from './Pins'
import { SecretsBar } from './SecretsBar'
import { AsideCard } from './AsideCard'
import { SpendingBar } from './SpendingBar'
import type { Spending } from '@shared/spending'
import { SmoothHeight } from './SmoothHeight'
import { TOOLBAR_GLYPH, TOOLBAR_ICON } from './composer-toolbar'
import { AlongsidePicker, McpPicker, ModelPicker, PersonaPicker, WebToggle, WorkToggle, ModeChip } from './ModelPicker'

/** The box around the toasts (App.tsx), which holds the composer's place for them. */
export const TOASTS_ID = 'toasts'

/**
 * Where the composer is, as --composer-height and --composer-middle on the toasts' box while it's
 * there, so toasts (App.tsx, styles.css) sit just above it as it grows, clear of the title bar's
 * buttons, and centred on it rather than the window when the sidebar's open (12.5). Not on the
 * page: a variable there restyled every element in the window each time the composer grew a line.
 */
function useToastsAbove(): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    const page = document.getElementById(TOASTS_ID)?.style
    if (!el || !page) return
    const observer = new ResizeObserver(() => {
      const { left, width, height } = el.getBoundingClientRect()
      page.setProperty('--composer-height', `${height}px`)
      page.setProperty('--composer-middle', `${left + width / 2}px`)
    })
    observer.observe(el)
    return () => {
      observer.disconnect()
      page.removeProperty('--composer-height')
      page.removeProperty('--composer-middle')
    }
  }, [])
  return ref
}

export function Composer({ busy, chatId }: { busy: boolean; chatId: string | null }) {
  const toastsAbove = useToastsAbove()
  const dictationApp = useStore((s) => s.settings?.dictationApp ?? false)
  /** The draft when you started speaking (12.25), which the words as you speak go after. */
  const spokenFrom = useRef<string | null>(null)
  const { text, attachments: pending, format } = useDraft(chatId)
  // Another chat's draft swaps every chip, which stays still.
  const chips = useListMotion<HTMLDivElement>(chipMotion, chatId ?? '')
  const modelInfo = useCurrentModelInfo()
  const currentModel = useCurrentModel()
  // Past a spending limit (14.4): the first ↩ shows it, and ↩ again sends anyway. `asked` names the
  // chat and the models it was shown for, so switching to another model past its own limit asks again.
  const [pastLimit, setPastLimit] = useState<{ spending: Spending; chatId: string | null; asked: string } | null>(null)
  const canDescribe = useCanDescribe()
  const updateDraft = useStore((s) => s.updateDraft)
  // Leaving a chat while speaking into it (12.25): its draft goes back to how it was.
  useEffect(
    () => () => {
      const before = spokenFrom.current
      spokenFrom.current = null
      if (before !== null) updateDraft(chatId, (draft) => ({ ...draft, text: before }))
    },
    [chatId, updateDraft],
  )
  const [dragging, setDragging] = useState(false)
  // As the clipboard chip setting says, right away when you change it (main applies it on the next open).
  const clipboardOffer = chipOffer(
    useStore((s) => s.clipboardOffer),
    useStore((s) => s.settings?.clipboardChip ?? 'off'),
  )
  const dismissClipboardOffer = useStore((s) => s.dismissClipboardOffer)
  const clipboardHistoryOn = useStore((s) => !!s.settings?.clipboardHistory)
  const setCameFrom = useStore((s) => s.setCameFrom)
  const expectSpokenReply = useStore((s) => s.expectSpokenReply)
  const focusComposer = useStore((s) => s.focusComposer)
  const send = useStore((s) => s.send)
  const queueMessage = useStore((s) => s.queueMessage)
  const steer = useStore((s) => s.steer)
  const betweenSteps = useBetweenSteps(chatId)
  const waitingCard = useWaitingCard(chatId)
  const replacing = useReplacing(chatId) && !busy
  const stopHint = useShortcutHint('stop-reply')
  /** Where ↑ and ↓ are in what you've sent (shared/message-history.ts). */
  const history = useRef<HistoryBrowse | null>(null)
  const prompts = useStore((s) => s.prompts)
  const runPrompt = useStore((s) => s.runPrompt)
  const setFolderPicker = useStore((s) => s.setFolderPicker)
  /** A link you pasted on its own, offered as a page to attach. */
  const [linkOffer, setLinkOffer] = useState<string | null>(null)
  /** A path with lines pasted on its own (`src/app.ts:30-40`), offered as those lines (8.3). */
  const [linesOffer, setLinesOffer] = useState<string | null>(null)
  /** Counts the × on offers to load pasted skills, which lib/skill-mentions.ts keeps, to show it. */
  const [, setDeclined] = useState(0)
  /**
   * The `@path`s tried in each chat's draft ('' is the new chat), so each is looked up once, with
   * whether it attached anything once the lookup is done: sending waits for the ones under way.
   */
  const triedMentions = useRef(new Map<string, Map<string, Promise<boolean>>>())
  /** `@path`s that may hold secrets, per draft, which sending said it would leave as text. */
  const leftAsText = useRef(new Map<string, Set<string>>())
  /** `@path`s that came in pasted text, per draft, which sending stops to show once it attaches them. */
  const pastedMentions = useRef(new Map<string, Set<string>>())
  /**
   * The path each `@name` was typed as, per draft, so lines added after a file's name
   * (`@ROADMAP.md:41-43`) are read from where it was (`docs/ROADMAP.md`), not the folder's top.
   */
  const mentionPaths = useRef(new Map<string, Map<string, string>>())
  /** The files sending last said were gone, per draft, so the next ↩ sends without them (8.12). */
  const goneShown = useRef(new Map<string, string>())
  /** Drafts whose leading `!` you typed, so ↩ runs their first line as a command (8.5). */
  const [bangTyped, setBangTyped] = useState<ReadonlySet<string>>(() => new Set())
  const markBang = (key: string, typed: boolean): void =>
    setBangTyped((was) => {
      if (was.has(key) === typed) return was
      const next = new Set(was)
      if (typed) next.add(key)
      else next.delete(key)
      return next
    })
  const bangLine = bangTyped.has(chatId ?? '') ? commandLine(text) : null
  /** The caret is on an armed command's line, where `@` is the shell's (`npm i @types/node`), not a mention. */
  const inCommand = (value: string, at: number | null): boolean =>
    bangTyped.has(chatId ?? '') && value.startsWith('!') && at !== null && !value.slice(0, at).includes('\n')
  const home = useStore((s) => s.home)
  const linked = useStore(currentFolder)
  const bangFolder = linked ? folderName(linked) : shortPath(home, home)
  /** Sending is under way, so a second ↩ meanwhile doesn't send it twice. */
  const submitting = useRef(false)
  // Whether the last ↩ was ⌥↩ (9.14), so the secrets bar's Mask and Send anyway start it in the
  // background too.
  const inBackground = useRef(false)
  const checkSecrets = useStore((s) => s.settings?.checkSecrets ?? true)
  const secretsStop = useSecretsStop()
  const secretsShown = secretsStop.shownFor(sendSignature(text.trim(), sentAttachments({ text, attachments: pending })))
  // The `/` menu (shared/slash-commands.ts): the one picked with ↑ and ↓, and whether Esc closed it.
  const [slashIndex, setSlashIndex] = useState(0)
  const [slashClosed, setSlashClosed] = useState(false)
  // Skills for the / menu (9.8): yours, Claude Code's, plugins' and the linked folder's, those that are on.
  const folder = linked
  const [slashSkills, setSlashSkills] = useState<SkillInfo[]>([])
  // Plugins' commands (9.9), by what you type after / (the plugin's name first when two clash).
  const [commands, setCommands] = useState<SlashCommand[]>([])
  useEffect(() => {
    let current = true
    const load = (): void => {
      reportErrors(
        api.skills
          .list(folder)
          .then((list) => current && setSlashSkills(list.filter((s) => s.enabled && !s.shadowedBy))),
      )
      reportErrors(api.plugins.list().then((list) => current && setCommands(pluginCommands(list))))
    }
    load()
    const stop = api.onEvent((event) => {
      if (event.type === 'skills-changed' || event.type === 'plugins-changed') load()
    })
    return () => {
      current = false
      stop()
    }
  }, [folder])
  const query = slashQuery(text)
  // Claude Code's own commands (/init, /code-review, yours and the folder's), while it works in the folder.
  // Any `/` at the start, not only the menu's: pasted `/plan add OAuth` must find your own /plan.
  const harnessCommands = useHarnessCommands(folder, text.startsWith('/'))
  // Where the caret is, for the `@` and `$` menus (MentionMenu.tsx, SkillMenu.tsx).
  const [caret, setCaret] = useState<number | null>(null)
  // Codex's own skills in a Codex chat, once a `$` or / asks; one with a name of ours goes as ours.
  const codexSkills = useHarnessSkills(folder, query !== null || text.includes('$'))
  const skills = [...slashSkills, ...codexSkills.filter((c) => !slashSkills.some((s) => s.name === c.name))]
  // Only the built-ins that can run now (as ⌘K lists them), and what you've used lately at the top.
  const slashOpen = query !== null && !slashClosed
  const slashCtx = useStore(useShallow((s) => (slashOpen ? commandContext(s) : null)))
  const picks = useStore((s) => s.picks)
  const slashRank = (key: string): number => frecency(picks, key, Date.now())
  const slashGroups = slashOpen
    ? slashSections(
        slashItems(query, { prompts, skills, commands, harness: harnessCommands, ctx: slashCtx, rank: slashRank }),
        query,
        slashRank,
      )
    : []
  const slashMenu = slashGroups.flatMap((g) => g.items)
  const slashPicked = slashMenu[Math.min(slashIndex, slashMenu.length - 1)]
  const mention = useMentionMenu({
    text,
    caret: inCommand(text, caret) ? null : caret,
    chatId,
    setText: (value, at) => {
      flushSync(() => setText(value))
      composerElement()?.setSelectionRange(at, at)
      setCaret(at)
    },
    attach: (path) => void attachMention(path),
    linkChat: (linked, title) => linkInline(linked, title),
  })
  const skillMenu = useSkillMenu({
    text,
    caret: inCommand(text, caret) ? null : caret,
    skills,
    setText: (value, at) => {
      flushSync(() => setText(value))
      composerElement()?.setSelectionRange(at, at)
      setCaret(at)
    },
    attach: (skill) => void attachSkill(skill, chatId, folder),
  })
  /** The skill a `$name` names, by its name. */
  const skillNamed = (name: string): SkillInfo | undefined => skills.find((s) => s.name === name)

  /**
   * Links a chat written in the text as `@title` (8.4), shown there as a link rather than a chip.
   * One linked already isn't linked twice: its link moves into the text instead. A file or folder
   * mentioned by the same name keeps it, and the chat takes a chip, since a name is one link.
   */
  const linkInline = (linked: string, title: string): void => {
    const attachments = useStore.getState().drafts[chatId ?? '']?.attachments ?? []
    const linkedAlready = attachments.find((a) => a.input.chat?.chatId === linked)
    const nameTaken = attachments.some((a) => a.mentioned === title && !a.input.chat)
    if (!linkedAlready) return linkChat(linked, chatId, nameTaken ? {} : { mentioned: title })
    if (nameTaken) return
    updateDraft(chatId, (draft) => ({
      ...draft,
      attachments: draft.attachments.map((a) => (a.key === linkedAlready.key ? { ...a, mentioned: title } : a)),
    }))
  }

  // Each chat has its own draft. Anything that waits (reading a file, sending) passes on the chat
  // it started in, so switching chats meanwhile can't put it in the wrong one.
  const setText = (value: string): void => updateDraft(chatId, (draft) => ({ ...draft, text: value }))
  const typed = (value: string, caret: number | null): void => {
    // A `!` you type first makes the message a command (8.5); pasted text starting with one never does.
    if (!value.startsWith('!')) markBang(chatId ?? '', false)
    else if (!text.startsWith('!') && caret === 1 && value.length === text.length + 1) markBang(chatId ?? '', true)
    setText(value)
    // About to ask: a connection to the provider, if the one from opening the window has gone (12.15).
    useStore.getState().warmUp(true)
    setCaret(caret)
    mention.reset()
    skillMenu.reset()
    setSlashIndex(0)
    setSlashClosed(false)
    // A space or new line typed after `@path` attaches what's there, and after `$name` sends that skill.
    if (caret && value.length === text.length + 1 && /\s/.test(value[caret - 1]!) && !inCommand(value, caret - 1)) {
      const mention = mentionBefore(value, caret - 1, pathsIn(chatId).keys())
      if (mention && outsideChats(value, [mention]).length > 0) void attachMention(mention.path)
      const named = skillBefore(
        value,
        caret - 1,
        skills.map((s) => s.name),
      )
      if (named) void attachSkill(skillNamed(named)!, chatId, folder)
    }
  }

  /**
   * The `@path`s in `value` that aren't the start of a chat linked as `@Its title`: a title like
   * `src/app is broken` isn't a path to attach.
   */
  const outsideChats = (value: string, mentions: Mention[]): Mention[] => {
    const attachments = useStore.getState().drafts[chatId ?? '']?.attachments ?? []
    const titles = attachments.flatMap((a) => (a.mentioned && a.input.chat ? [a.mentioned] : []))
    const chats = chatMentionRanges(value, titles)
    return mentions.filter((m) => !chats.some(([start, end]) => m.start >= start && m.start < end))
  }

  /** A chat's draft's entry in one of the per-draft maps above, made when it has none. */
  const inDraft = <T,>(map: Map<string, T>, to: string | null, make: () => T): T => {
    const key = to ?? ''
    const found = map.get(key) ?? make()
    map.set(key, found)
    return found
  }

  /** The `@path`s looked up in a chat's draft. */
  const triedIn = (to: string | null): Map<string, Promise<boolean>> =>
    inDraft(triedMentions.current, to, () => new Map<string, Promise<boolean>>())
  /** The path each `@name` in a chat's draft was typed as. */
  const pathsIn = (to: string | null): Map<string, string> =>
    inDraft(mentionPaths.current, to, () => new Map<string, string>())

  /**
   * Attaches the folder, file or page at an `@path` you typed, once per draft, and writes it as
   * `@name` (shared/folders.ts) once it's attached. A path with nothing there stays as you typed it.
   * Resolves once the attachment is in the draft, or its chip is there saying it's on its way:
   * audio being transcribed and pages being fetched take a while, and sending says to wait for them.
   * Resolves to whether there was something to attach.
   */
  const attachMention = (path: string, to = chatId): Promise<boolean> => {
    const tried = triedIn(to)
    const earlier = tried.get(path)
    if (earlier) {
      // Typed again after its link was deleted: it's still in the draft, so writing its name again
      // makes it a link that goes with the message.
      const name = [...pathsIn(to)].find(([, typed]) => typed === path)?.[0]
      if (name) void earlier.then((found) => found && renameMention(path, name, to))
      return earlier
    }
    const lookup = lookUpMention(path, to)
    tried.set(path, lookup)
    return lookup
  }

  const lookUpMention = async (path: string, to: string | null): Promise<boolean> => {
    // A page is renamed to its site; a file or folder to its name.
    if (isWebUrl(path)) {
      void addLink(path, to).then((page) => page && renameMention(path, siteOf(path), to))
      return true
    }
    try {
      // `@src/app.ts:30-40`: those lines of it (Link code, 8.3), named by its path and range.
      // With no file before the `:`, it may be part of the name (`notes:2`), so the whole is tried.
      const withLines = pathAndLines(path)
      // Only what this attaches becomes its link, not another attachment of the same name.
      const before = new Set((useStore.getState().drafts[to ?? '']?.attachments ?? []).map((a) => a.key))
      // Lines added after a file's `@name` are read from where it was typed (mentionPaths).
      const typedAs = withLines && pathsIn(to).get(withLines.path)
      const lines = withLines && (await attachLines(typedAs ?? withLines.path, withLines.range, to))
      if (lines) {
        renameMention(path, lines.name, to, before)
        return true
      }
      const found = await attachPath(path, to)
      if (found && 'audio' in found) void addAudio(found.audio, to).then((a) => a && renameMention(path, a.name, to))
      else if (found && 'video' in found)
        void addVideo(found.video, to).then((a) => a && renameMention(path, a.name, to))
      else if (found) renameMention(path, found.name, to, before)
      return !!found
    } catch (error) {
      toast.error((error as Error).message)
      return false
    }
  }

  /**
   * Writes `@path` as `@name` in a chat's draft, keeping the caret where it was. A file or folder
   * that wasn't in the draft `before` shows as a link from now on, not a chip
   * (composer-mentions.tsx).
   */
  const renameMention = (path: string, name: string, to: string | null, before?: Set<number>): void => {
    // A quoted name is a mention too, of a path from your home folder; it's not one to look up.
    triedIn(to).set(name, Promise.resolve(true))
    const paths = pathsIn(to)
    if (before) paths.set(name, path)
    // The text box shows this draft only if you're still in the chat it's for.
    const input = useStore.getState().currentChatId === to ? composerElement() : null
    let caret: number | null = null
    // This can land while you're typing, so the new text goes on screen and the caret back in its
    // place at once: put back a frame later, the caret would land behind what you typed meanwhile.
    flushSync(() =>
      updateDraft(to, (draft) => {
        const mentions = mentionsWith(draft.text, paths.keys())
        const renamed = renameMentions(draft.text, path, name, input?.selectionStart ?? null, mentions)
        caret = renamed.caret
        // A chat linked by the same name keeps it, and this takes a chip: a name is one link.
        const chatHasName = draft.attachments.some((a) => a.input.chat && a.mentioned === name)
        const attachments = draft.attachments.map((a) =>
          before &&
          !before.has(a.key) &&
          a.input.name === name &&
          LINKED_KINDS.has(a.input.kind) &&
          !a.inFolder &&
          !chatHasName
            ? { ...a, mentioned: name }
            : a,
        )
        return { ...draft, text: renamed.text, attachments }
      }),
    )
    if (input && caret !== null) input.setSelectionRange(caret, caret)
  }

  /** A PDF goes as its text instead of the file, or back. */
  const toggleText = (key: number): void =>
    updateDraft(chatId, (draft) => ({
      ...draft,
      attachments: draft.attachments.map((p) =>
        p.key === key ? { ...p, input: { ...p.input, asText: !p.input.asText } } : p,
      ),
    }))
  const pdfs = usePdfSending(pending)

  /** Removes a file, or a folder with the files ticked in it. */
  const remove = (key: number): void =>
    updateDraft(chatId, (draft) => {
      const gone = (p: DraftAttachment): boolean => p.key === key || p.inFolder === key
      revokeUrls(draft.attachments.filter(gone))
      // A chip still waiting, like audio being transcribed, stops what it waits on (7.22).
      stopWaiting(draft.attachments.filter(gone).map((p) => p.key))
      return { ...draft, attachments: draft.attachments.filter((p) => !gone(p)) }
    })

  /** Opening a file in the composer, and its ⋯ menu, with the text the model will read where it's known already. */
  const actionsOf = ({ input, key, pdfText }: DraftAttachment): AttachmentActions => {
    const actions = attachmentActions(input, {
      data: input.data,
      text:
        (input.audio && namedTranscript(input.audio.transcript, input.audio.names)) ??
        input.description ??
        pdfText ??
        (input.page || input.chat ? new TextDecoder().decode(input.data) : undefined),
    })
    // Who said what in a recording (8.14), then names for its speakers.
    if (input.kind === 'audio' && input.audio) {
      actions.menu.push(
        input.audio.speakers
          ? { label: 'Name speakers…', run: () => useStore.getState().nameSpeakers({ to: chatId, key }) }
          : { label: 'Who said what', run: () => void labelDraftSpeakers(chatId, key) },
      )
    }
    // A document an app reads better (8.11): Pages, Numbers or Keynote exports it as Office's own.
    const app = input.kind === 'document' ? documentType(input.name)?.app : undefined
    if (app) actions.menu.push({ label: `Read with ${app}`, run: () => void readDraftWithApp(chatId, key) })
    // A Word or PowerPoint file's pictures can stay behind (8.10).
    if (input.document?.pictures?.length) {
      actions.menu.push({
        label: input.noPictures ? 'Send with pictures' : 'Send without pictures',
        run: () =>
          updateDraft(chatId, (draft) => ({
            ...draft,
            attachments: draft.attachments.map((p) =>
              p.key === key ? { ...p, input: { ...p.input, noPictures: !p.input.noPictures } } : p,
            ),
          })),
      })
    }
    // A linked chat (8.4) can go as the other form, or have its summary written again.
    if (input.chat) {
      const relink = (form: ChatLink['form']): void => reportErrors(relinkChat(chatId, key, form))
      const full = input.chat.form === 'full'
      actions.menu.push({
        label: full ? 'Send its summary instead' : 'Send its full text instead',
        run: () => relink(full ? 'summary' : 'full'),
      })
      if (!full) actions.menu.push({ label: 'Write the summary again', run: () => relink('summary') })
    }
    // Only when a connected model can see to describe it (12.10).
    if (input.kind === 'image' && canDescribe)
      actions.menu.push({
        label: input.description ? 'Describe again' : 'Describe for models that can’t see',
        run: () => void describeDraftImage(chatId, key),
      })
    return actions
  }

  // Each mentioned file, folder or chat, drawn as a link in the text (composer-mentions.tsx). One
  // whose `@name` you've deleted stays in the draft, unseen and not sent, so ⌘Z or typing it again
  // brings it back.
  const links = new Map<string, MentionLink>()
  for (const p of pending) {
    if (!p.mentioned) continue
    if (p.input.kind === 'skill') {
      const skill = skillNamed(p.input.name)
      links.set(p.mentioned, {
        kind: 'skill',
        onOpen: skill && (() => openSkillFile(skill)),
        label: 'open its SKILL.md',
        waiting: !!p.waiting,
        title: skill && oneLine(skill.description),
      })
    } else if (p.input.chat) {
      // Opening it keeps this draft, as every chat keeps its own; ⌘[ comes back to it.
      const linked = p.input.chat.chatId
      const open = () => void useStore.getState().openChat(linked)
      links.set(p.mentioned, { kind: 'chat', onOpen: open, label: 'open it', waiting: !!p.waiting })
    } else if (p.input.kind === 'folder') {
      const pick = p.folder ? () => setFolderPicker({ draft: chatId ?? '', key: p.key }) : undefined
      links.set(p.mentioned, { kind: 'folder', onOpen: pick, label: 'pick its files' })
    } else {
      links.set(p.mentioned, { kind: 'file', onOpen: actionsOf(p).open, label: 'Quick Look it' })
    }
  }
  const pieces = links.size > 0 ? splitMentions(text, links.keys(), mentionWriter(pending)) : []
  const linkedNames = pieces.flatMap((piece) => (piece.mention ? [piece.mention] : []))
  const drawnMentions: DrawnMention[] = []
  for (let i = 0, at = 0; i < pieces.length; at += pieces[i]!.text.length, i++) {
    const { mention, text: written } = pieces[i]!
    const link = mention === undefined ? undefined : links.get(mention)
    if (link)
      drawnMentions.push({
        from: at,
        to: at + written.length,
        kind: link.kind,
        name: mention!,
        waiting: link.waiting,
        title: link.title,
      })
  }
  const chipCount = pending.filter((p) => p.inFolder === undefined && !p.mentioned).length
  // Skills that pasted text names, offered rather than loaded: you may not have read all of it.
  const offeredSkills = skillsNamed(
    text,
    skills.map((s) => s.name),
  ).filter(
    (name) =>
      pastedSkill(chatId, name) &&
      !declinedSkill(chatId, name) &&
      !pending.some((p) => p.input.kind === 'skill' && p.input.name === name),
  )
  /** ⌘-click on a link opens it, as in an editor; a plain click puts the caret there. */
  const openLinkAt = (at: number): void => {
    let end = 0
    for (const piece of pieces) {
      end += piece.text.length
      if (at < end) return void (piece.mention && links.get(piece.mention)?.onOpen?.())
    }
  }

  const takeClipboard = async (): Promise<void> => {
    await attachClipboard(chatId)
    focusComposer()
  }

  /**
   * `anyway`: send any secrets as they are, rather than stopping or masking them. `background`: ⌥↩
   * or ↩; left out (the secrets bar's buttons), as the last key said.
   */
  const submit = async (anyway = false, background?: boolean): Promise<void> => {
    if (submitting.current) return
    submitting.current = true
    if (background !== undefined) inBackground.current = background
    try {
      await sendDraft(anyway, inBackground.current)
    } finally {
      submitting.current = false
    }
  }

  // `/new <message>` from another chat: its text is this new chat's draft, sent once it shows.
  useEffect(() => {
    const pending = sendInNewChat
    if (chatId !== null || !pending) return
    sendInNewChat = null
    // Not submit(): the ↩ that ran /new is still in it, so it would skip this as a second send.
    // A ↩ while it sends is still kept out, as submit() keeps it.
    submitting.current = true
    void sendDraft(false).finally(() => {
      submitting.current = false
      // The new chat's draft from before comes back, once what was moved here is sent or cleared:
      // a send that stopped (the secrets bar, a spending limit) leaves it in the composer.
      const left = useStore.getState().drafts['']
      if (pending.before && !left?.text.trim() && !left?.attachments.length) updateDraft(null, () => pending.before!)
      else if (pending.before) beforeNewChat = pending.before
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId])
  const newDraftEmpty = useStore(
    (s) => chatId === null && !s.drafts['']?.text.trim() && !s.drafts['']?.attachments.length,
  )
  useEffect(() => {
    if (!newDraftEmpty || !beforeNewChat) return
    const before = beforeNewChat
    beforeNewChat = null
    updateDraft(null, () => before)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newDraftEmpty])

  /** Back to the text from the secrets bar, with the first secret in your message selected. */
  const editSecrets = (): void => {
    const first = secretsShown?.find((f) => f.where === 'your message')?.secrets[0]
    secretsStop.dismiss()
    focusComposer()
    if (!first) return
    // The bar is about the trimmed text, so its secrets start after any space it began with.
    const offset = text.length - text.trimStart().length
    requestAnimationFrame(() => composerElement()?.setSelectionRange(first.start + offset, first.end + offset))
  }

  /**
   * Sends the draft; `background` (⌥↩) starts it as a background task instead (9.14). `asTyped`: a
   * `/word` of ours in it goes as a message, for the harness to run (a review command, sendReview).
   */
  const sendDraft = async (anyway: boolean, background = false, asTyped = false): Promise<void> => {
    // `!git diff` you typed runs, and what it prints joins the draft in place of the line (8.5).
    // Nothing is sent: you ask about it with the next ↩.
    if (bangLine) {
      const to = chatId
      if (await runInShell(bangLine.command, to)) {
        markBang(to ?? '', false)
        updateDraft(to, (d) => ({ ...d, text: bangLine.rest }))
      }
      return
    }
    // One of pockagent's own / commands typed in full (`/compact the API`) runs rather than going
    // as a message, even mid-reply. A plugin's command or your own Claude Code command of the same
    // name goes as typed instead, for them to run.
    const typedSlash = typedCommand(useStore.getState().drafts[chatId ?? '']?.text ?? '')
    if (
      !asTyped &&
      typedSlash &&
      slashBuiltin(typedSlash.name) &&
      !typedGoesElsewhere(typedSlash.name, { commands, harness: harnessCommands })
    )
      return runTyped(typedSlash.name, typedSlash.rest, anyway)
    // An `@path` you haven't finished with a space is attached now, unless it may hold secrets:
    // pasted text could name one. Then the draft is read again.
    const tried = triedIn(chatId)
    const warned = inDraft(leftAsText.current, chatId, () => new Set<string>())
    const pasted = inDraft(pastedMentions.current, chatId, () => new Set<string>())
    const mentions = outsideChats(text, mentionsWith(text, pathsIn(chatId).keys()))
    const secrets = new Set(
      mentions.filter((m) => !tried.has(m.path) && !isWebUrl(m.path) && mayHoldSecrets(m.path)).map((m) => m.path),
    )
    const unwarned = [...secrets].find((path) => !warned.has(path))
    if (unwarned) {
      secrets.forEach((path) => warned.add(path))
      const name = unwarned.slice(unwarned.lastIndexOf('/') + 1)
      toast(`${name} may hold secrets, so sending doesn’t attach it. Press ↩ again to send it as text.`, {
        description: 'Type a space after it to attach it.',
      })
      return
    }
    const fromPaste = new Set(mentions.filter((m) => pasted.has(m.path) && !tried.has(m.path)).map((m) => m.path))
    const attached = await Promise.all(
      mentions.filter((m) => !secrets.has(m.path)).map(async (m) => ((await attachMention(m.path)) ? m.path : null)),
    )
    // You didn't write pasted text and may not have read all of it, so what it attached is shown
    // before it goes. What you typed goes straight away: you know what you named.
    const shown = attached.filter((path) => path !== null && fromPaste.has(path)) as string[]
    if (shown.length > 0) {
      const names = shown.map((path) => (isWebUrl(path) ? siteOf(path) : path.slice(path.lastIndexOf('/') + 1)))
      const what = names.length <= 2 ? names.join(' and ') : `${names.length} things`
      toast(`Attached ${what} from what you pasted. Press ↩ again to send.`)
      return
    }
    // A `$name` you typed or a saved prompt wrote goes with its skill, even last with no space after
    // it. Pasted ones stay text unless you take the offer above the composer.
    const inDraftNow = useStore.getState().drafts[chatId ?? '']?.attachments ?? []
    const attachedSkills = new Set(inDraftNow.flatMap((p) => (p.input.kind === 'skill' ? [p.input.name] : [])))
    const toLoad = skillsNamed(
      text,
      skills.map((s) => s.name),
    ).filter((name) => !attachedSkills.has(name) && !pastedSkill(chatId, name))
    await Promise.all(toLoad.map((name) => attachSkill(skillNamed(name)!, chatId, folder)))
    // Ticked and `@path` files go as they are now (8.12). One that's gone since stops ↩ once to
    // say so; the next ↩ sends without it.
    const gone = await freshenDraft(chatId)
    if (gone.length > 0) {
      const names = gone.map((g) => g.name).join('\n')
      if (goneShown.current.get(chatId ?? '') !== names) {
        goneShown.current.set(chatId ?? '', names)
        const what = gone.length === 1 ? `${gone[0]!.name} is` : `${gone.length} files are`
        toast(`${what} gone since you attached ${gone.length === 1 ? 'it' : 'them'}. Press ↩ again to send without.`)
        return
      }
      updateDraft(chatId, (d) => dropAttachments(d, new Set(gone.map((g) => g.key))))
    }
    const draft = useStore.getState().drafts[chatId ?? ''] ?? { text: '', attachments: [] }
    let message = draft.text.trim()
    // A plugin's command (9.9): `/review src/app.ts` goes as its prompt, with what you typed filled in.
    const typed = typedCommand(message)
    const command = typed && commands.find((c) => c.slash === typed.name)
    if (command) message = fillCommand(command, typed.rest)
    let pending = sentAttachments(draft)
    // After acting on selected text, ↩ in an empty composer puts the reply in its place.
    if (!message && pending.length === 0 && replacing) return replaceSelection()
    if (!message && pending.length === 0) return
    const waiting = pending.find((p) => p.waiting)
    if (waiting) {
      toast(`Wait for ${waiting.input.name} to finish, or remove it.`)
      return
    }
    // Pins too long for the model leave no room for anything, and compaction can't shrink them.
    // A message that only saves a fact to memory sends nothing, so it can still go.
    const { contextSize } = useStore.getState()
    if (
      contextSize?.chatId === chatId &&
      pinsLevel(contextSize.size) === 'too-big' &&
      rememberedFact(message) === null
    ) {
      toast.error(`Your pins are too long for ${modelInfo?.name ?? 'this model'}. Unpin something or switch model.`)
      return
    }
    // Past a spending limit on a model that charges (14.4), the first ↩ says so; the next keeps
    // going past it for the rest of the day or month, and sends. Side by side, the second model's
    // limit counts too, or main would refuse it with no way to keep going (Review 1).
    const alongside = background ? null : useStore.getState().alongside[chatId ?? '']
    const models = [currentModel, alongside].filter((m): m is NonNullable<typeof m> => !!m)
    const past = (
      await Promise.all(
        models.map(async (model) => ({ model, spending: await api.usage.stops(model).catch(() => null) })),
      )
    ).flatMap(({ model, spending }) => (spending ? [{ model, spending }] : []))
    const asked = [chatId ?? '', ...past.map((p) => p.model.providerId)].join(' ')
    if (past.length > 0 && pastLimit?.asked !== asked) {
      setPastLimit({ spending: past[0]!.spending, chatId, asked })
      return
    }
    for (const { model } of past) await api.usage.keepGoing(model)
    setPastLimit(null)
    // Keys and passwords: the first ↩ says what it found, the next masks them (shared/secrets.ts).
    if (checkSecrets && !anyway) {
      const found = secretsIn(message, pending)
      if (secretsStop.stops(sendSignature(message, pending), found)) return
      if (found.length > 0) ({ text: message, attachments: pending } = maskDraft(chatId, message, pending))
    }
    secretsStop.dismiss()
    setLinkOffer(null)
    setLinesOffer(null)
    triedMentions.current.delete(chatId ?? '')
    leftAsText.current.delete(chatId ?? '')
    pastedMentions.current.delete(chatId ?? '')
    forgetPastedSkills(chatId)
    mentionPaths.current.delete(chatId ?? '')
    goneShown.current.delete(chatId ?? '')
    markBang(chatId ?? '', false)
    // ⌥↩: a background task (9.14), in a new chat that runs without opening. The draft clears once
    // it has started, so a failure leaves it to send again.
    if (background) {
      inBackground.current = false
      await startInBackground(
        message,
        pending.map((p) => p.input),
        chatId,
        { checked: true, format: draft.format ?? null },
      )
      revokeUrls(pending)
      updateDraft(chatId, () => ({ text: '', attachments: [] }))
      return
    }
    // A harness waiting on its question or plan card takes what you write as your answer: it reads
    // nothing else until then. One question gets it as your own answer; a plan, as what to change.
    if (busy && chatId && waitingCard && pending.length === 0) {
      const questions = questionsOf(waitingCard.toolName, waitingCard.input)
      const answer: ToolAnswer =
        questions?.length === 1 ? { answers: { [questions[0]!.id]: [message] } } : { deny: true, reason: message }
      if (await api.tools.answer(chatId, waitingCard.toolCallId, answer)) {
        updateDraft(chatId, () => ({ text: '', attachments: [] }))
        return
      }
    }
    // While the reply is between tool steps, it goes in before the next one (9.5); files wait.
    if (busy && chatId && betweenSteps && pending.length === 0 && (await steer(chatId, message))) {
      updateDraft(chatId, () => ({ text: '', attachments: [] }))
      return
    }
    if (busy && chatId) {
      // It goes when the reply finishes. Spoken, its own reply is read aloud: the one finishing now
      // started before this, so it isn't (10.4, Review 2).
      if (draft.spoken) expectSpokenReply(chatId)
      queueMessage(chatId, { text: message, attachments: pending, format: draft.format ?? null })
      updateDraft(chatId, () => ({ text: '', attachments: [] }))
      return
    }
    revokeUrls(pending)
    updateDraft(chatId, () => ({ text: '', attachments: [] }))
    dismissClipboardOffer()
    setCameFrom(null)
    // Spoken, its reply is read aloud once it's done (10.4).
    if (draft.spoken) expectSpokenReply(chatId)
    send(
      message,
      pending.map((p) => p.input),
      undefined,
      draft.format ?? null,
    ).catch((error: Error) => {
      toast.error(error.message)
      // Put back what you wrote so nothing is lost (unless you've started typing again). A new
      // chat may have been created before the send failed; then that's where it goes back.
      const to = chatId ?? useStore.getState().currentChatId
      updateDraft(to, (now) => ({
        text: now.text || draft.text,
        attachments: [...now.attachments, ...copyDraftAttachments(draft.attachments)],
        format: now.format ?? draft.format ?? null,
      }))
    })
  }

  const moveInHistory = async (input: ComposerInput, step: HistoryStep): Promise<void> => {
    const to = chatId
    let browse: HistoryBrowse | null
    if (isBrowsing(history.current, text)) {
      browse = stepHistory(history.current, step)
    } else {
      // A first ↑ from an empty composer. Don't fill it if you've typed or moved on meanwhile.
      const entries = await api.messages.history()
      const state = useStore.getState()
      if (entries.length === 0 || state.currentChatId !== to || state.drafts[to ?? '']?.text) return
      browse = { entries, index: 0 }
    }
    history.current = browse
    const value = browse ? browse.entries[browse.index]! : ''
    // A recalled `!ls` goes as text, as a pasted one does: only a `!` you type runs (8.5).
    markBang(to ?? '', false)
    updateDraft(to, (draft) => ({ ...draft, text: value }))
    // Going up leaves the caret at the start, ready for the next ↑; going down, at the end.
    requestAnimationFrame(() => {
      const at = step === 'older' ? 0 : value.length
      input.setSelectionRange(at, at)
    })
  }

  /** Runs what you picked in the `/` menu, in place of the `/word` you typed. */
  const pickSlash = (item: SlashItem): void => {
    // For the menu's Recent. A built-in counts once it runs (runSlash).
    if (item.kind !== 'builtin') useStore.getState().addPick(slashPickKey(item))
    if (item.kind === 'builtin') {
      // One that needs text waits for it (`/rename `), and ↩ runs it then; the rest run now.
      if (takesText(item.builtin)) {
        const written = `/${item.builtin.name} `
        flushSync(() => setText(written))
        composerElement()?.setSelectionRange(written.length, written.length)
        return
      }
      // A review command sends a message, as if typed with nothing after it.
      if (isReviewKind(item.builtin.name)) {
        flushSync(() => setText(`/${item.builtin.name}`))
        void sendReview(item.builtin.name, '', false)
        return
      }
      // Run first, while the `/word` is still there: a command may look at the composer.
      runSlash(item.builtin, '')
      setText('')
      return
    }
    setText('')
    if (item.kind === 'prompt') return reportErrors(runPrompt(item.prompt))
    // A plugin's command (9.9): it waits for what you type after it, then goes as its prompt.
    if (item.kind === 'command') {
      setText(`/${item.command.slash} `)
      return
    }
    // Claude Code's own: it goes as typed, with what you add after it, and Claude Code runs it.
    if (item.kind === 'harness') {
      setText(`/${item.command.name} `)
      return
    }
    // A skill is written as `$name`, as the `$` menu writes it, and goes with the message (9.8).
    if (item.kind === 'skill') {
      const written = `${writtenSkill(item.skill.name)} `
      flushSync(() => setText(written))
      composerElement()?.setSelectionRange(written.length, written.length)
      void attachSkill(item.skill, chatId, folder)
      return
    }
  }

  /**
   * One of pockagent's own / commands typed with what goes after it (`/rename Tidy notes`), on ↩:
   * it runs, and is never sent or queued as a message. /new and /background send their text, in
   * a new chat and as a background task.
   */
  const runTyped = async (name: string, rest: string, anyway: boolean): Promise<void> => {
    const builtin = slashBuiltin(name)!
    const after = rest.trim()
    if (isReviewKind(builtin.name)) return sendReview(builtin.name, after, anyway)
    if (builtin.name === 'background' && after) {
      setText(after)
      return sendDraft(anyway, true)
    }
    if (builtin.name === 'new' && after) {
      if (chatId === null) {
        setText(after)
        return sendDraft(anyway)
      }
      // The new chat's composer sends it once it shows (sendInNewChat, below), with what's attached
      // here. Whatever the new chat's draft held comes back after.
      const drafts = useStore.getState().drafts
      const here = drafts[chatId] ?? { text: '', attachments: [] }
      const before = drafts['']
      updateDraft(chatId, () => ({ text: '', attachments: [] }))
      updateDraft(null, () => ({ ...here, text: after }))
      sendInNewChat = { before: before?.text.trim() || before?.attachments.length ? before : undefined }
      runCommand('new-chat')
      return
    }
    if (runSlash(builtin, after)) setText('')
  }

  /**
   * /code-review, /security-review or /init (shared/review.ts), done by whoever works in the chat.
   * Claude Code's own and Codex's own review go as typed, for the harness to run; the rest go as
   * pockagent's prompt, with the changes attached for a model that can't read the folder. With
   * nothing to review, a toast says so and nothing goes.
   */
  const sendReview = async (kind: ReviewKind, typed: string, anyway: boolean): Promise<void> => {
    const state = useStore.getState()
    const ctx = commandContext(state)
    const builtin = slashBuiltin(kind)!
    const why = slashUnavailable(builtin, ctx)
    if (why) return void toast(`Can’t /${kind} now: ${why}.`)
    state.addPick(slashPickKey({ kind: 'builtin', builtin, name: kind, title: slashTitle(builtin, ctx) }))
    const way = reviewWay(kind, ctx.harness)
    // By its own name, which the harness knows: `/review` typed is Claude Code's other command, and
    // Codex only reviews for `/code-review`.
    const asTyped = `/${kind}${typed ? ` ${typed}` : ''}`
    // Claude Code says so itself when there's nothing to review.
    if (way === 'typed' && ctx.harness === 'claude-code') {
      setText(asTyped)
      return sendDraft(anyway, false, true)
    }
    const folder = currentFilesFolder(state)!
    // The branch's pull request's base, where the branch chip knows it, over the default branch.
    const git = useGit.getState()
    const base = git.folder === folder && git.prs && git.prBranch === git.status?.branch ? git.prs.pr.base : null
    const request = await api.folders.review(folder, kind, typed, way === 'diff', base).catch((error: Error) => {
      toast.error(error.message)
      return null
    })
    if (!request) return
    if ('nothing' in request) return void toast(request.nothing)
    if (way === 'diff' && request.diff) {
      const { name, text } = request.diff
      await addFiles([new File([text], name, { type: 'text/x-diff' })], chatId)
    }
    setText(way === 'typed' ? asTyped : request.text)
    return sendDraft(anyway, false, true)
  }

  const onPaste = (e: ClipboardEvent, input: ComposerInput): void => {
    if (!e.clipboardData) return
    const files = [...e.clipboardData.files]
    if (files.length > 0) {
      e.preventDefault()
      void addFiles(files, chatId)
      return
    }
    const pasted = e.clipboardData.getData('text/plain')
    // A chat's link (its menu → Copy link) links that chat in, as @ does: the model can't open the link.
    // Only the chats @ offers: a temporary one is kept nowhere, so its summary mustn't be either.
    const linked = pastedChatId(pasted)
    const state = useStore.getState()
    const target = linked && linked !== chatId ? state.chats.find((c) => c.id === linked && !c.temporary) : undefined
    if (target) {
      e.preventDefault()
      // In the text where you pasted, as `@Its title`, as the `@` menu writes it.
      const [start, end] = [input.selectionStart, input.selectionEnd]
      const before = start > 0 && !/\s/.test(text[start - 1]!) ? ' ' : ''
      const after = /^\s/.test(text.slice(end)) ? '' : ' '
      const written = `${before}@${target.title}${after}`
      const at = start + written.length
      flushSync(() => setText(text.slice(0, start) + written + text.slice(end)))
      input.setSelectionRange(at, at)
      setCaret(at)
      linkInline(target.id, target.title)
      return
    }
    // A link on its own goes in as text, as you pasted it, with an offer to attach its page.
    if (isWebUrl(pasted.trim())) setLinkOffer(pasted.trim())
    setLinesOffer(pastedLines(pasted))
    // Any `@path` in it is attached by sending, which stops to show what it attached first.
    const fromPaste = inDraft(pastedMentions.current, chatId, () => new Set<string>())
    for (const m of findMentions(pasted)) fromPaste.add(m.path)
    // A `$name` in it stays text, with an offer to load the skill (SkillsOffer).
    markPastedSkills(chatId, pasted)
  }

  const onDrop = (e: DragEvent): void => {
    e.preventDefault()
    dropFiles(e.dataTransfer)
  }

  const dropFiles = (dropped: DataTransfer): void => {
    setDragging(false)
    // The drop's items only last for this event, so sort folders from files now.
    const to = chatId
    const files: File[] = []
    const folders: string[] = []
    for (const item of dropped.items) {
      const file = item.kind === 'file' ? item.getAsFile() : null
      if (!file) continue
      if (item.webkitGetAsEntry()?.isDirectory) folders.push(api.pathForFile(file))
      else files.push(file)
    }
    void addFiles(files, to)
    // One folder opens the picker; with several, their chips do.
    for (const path of folders) reportErrors(attachPath(path, to, { pick: folders.length === 1 }))
  }

  // Files dropped anywhere in the window attach, not only on the composer (Liam's list): a
  // picture dragged from Finder lands wherever the window is. A chat dragged in the sidebar isn't
  // files, and the composer's own drop comes first.
  const dropInWindow = useEffectEvent(dropFiles)
  useEffect(() => {
    const files = (e: globalThis.DragEvent): boolean => !e.defaultPrevented && !!e.dataTransfer?.types.includes('Files')
    const over = (e: globalThis.DragEvent): void => {
      if (!files(e)) return
      e.preventDefault()
      setDragging(true)
    }
    const leave = (e: globalThis.DragEvent): void => {
      if (!e.relatedTarget) setDragging(false)
    }
    const drop = (e: globalThis.DragEvent): void => {
      if (!files(e)) return
      e.preventDefault()
      dropInWindow(e.dataTransfer!)
    }
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [])

  return (
    <div
      ref={toastsAbove}
      className="relative px-3 pb-3"
      onDragOver={(e) => {
        // Only files attach: not a chat dragged from the sidebar (12.14), nor text.
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <ContextWarning />
      <ColdCacheNote />
      <AlongsideNote />
      <KeptWorktreeNote />
      <MergeCard />
      <MergedNote />
      <ChecksNote />
      {secretsShown && (
        <SecretsBar
          found={secretsShown}
          onMask={() => void submit()}
          onSendAnyway={() => void submit(true)}
          onEdit={editSecrets}
          className="mx-auto mb-2 max-w-reading"
        />
      )}
      {pastLimit && pastLimit.chatId === chatId && (
        <SpendingBar
          spending={pastLimit.spending}
          onSendAnyway={() => void submit()}
          className="mx-auto mb-2 max-w-reading"
        />
      )}
      {chatId && <AsideCard chatId={chatId} busy={busy} />}
      {chatId && <PinnedStrip chatId={chatId} />}
      {chatId && <SteerChip chatId={chatId} />}
      {chatId && !busy && <PlanReady chatId={chatId} />}
      {chatId && <QueuedChip chatId={chatId} />}
      {replacing && !text.trim() && pending.length === 0 && <ReplaceBar />}
      {linkOffer && text.includes(linkOffer) && (
        <div className="mx-auto mb-2 flex max-w-reading items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setLinkOffer(null)
              focusComposer()
              void addLink(linkOffer, chatId)
            }}
            className="flex min-w-0 items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs hover:border-brand"
          >
            <GlobeIcon className="size-3.5 shrink-0 text-brand" />
            <span className="truncate text-muted-foreground">Attach the page from {siteOf(linkOffer)}</span>
            <PlusIcon className="size-3.5 shrink-0" />
          </button>
          <button
            type="button"
            aria-label="Don’t attach the page"
            title="Don’t attach the page"
            className="rounded-full p-1 text-muted-foreground hover:bg-muted active:bg-pressed"
            onClick={() => {
              setLinkOffer(null)
              focusComposer()
            }}
          >
            <XIcon className="size-3" />
          </button>
        </div>
      )}
      {bangLine && (
        <div className="mx-auto mb-2 flex max-w-reading items-center gap-1.5 px-1 text-xs text-muted-foreground">
          <TerminalIcon className="size-3.5 shrink-0 text-brand" />
          <span className="truncate">↩ runs it in {bangFolder} and attaches what it prints, without sending</span>
        </div>
      )}
      {offeredSkills.length > 0 && (
        <SkillsOffer
          names={offeredSkills}
          onLoad={() => {
            const to = chatId
            for (const name of offeredSkills) void attachSkill(skillNamed(name)!, to, folder)
            focusComposer()
          }}
          onDismiss={() => {
            declineSkills(chatId, offeredSkills)
            setDeclined((n) => n + 1)
            focusComposer()
          }}
        />
      )}
      {linesOffer && text.includes(linesOffer) && (
        <LinesOffer
          pasted={linesOffer}
          onAttach={() => {
            const offer = linesOffer
            const to = chatId
            const split = pathAndLines(offer)!
            setLinesOffer(null)
            focusComposer()
            // What you pasted becomes the mention of what it attached, as a typed `@path` does.
            void attachLines(split.path, split.range, to).then(
              (lines) => {
                if (!lines) return void toast.error(`There’s no file at ${split.path}.`)
                triedIn(to).set(lines.name, Promise.resolve(true))
                const written = /\s/.test(lines.name) ? `@"${lines.name}"` : `@${lines.name}`
                updateDraft(to, (draft) => ({ ...draft, text: draft.text.replace(offer, written) }))
              },
              (error: Error) => toast.error(error.message),
            )
          }}
          onDismiss={() => {
            setLinesOffer(null)
            focusComposer()
          }}
        />
      )}
      {clipboardOffer && (
        <div className="mx-auto mb-2 flex max-w-reading items-center gap-1.5">
          <button
            type="button"
            onClick={() => void takeClipboard()}
            className="flex min-w-0 items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs hover:border-brand"
          >
            <ClipboardIcon className="size-3.5 shrink-0 text-brand" />
            <span className="truncate text-muted-foreground">{chipLabel(clipboardOffer)}</span>
            <PlusIcon className="size-3.5 shrink-0" />
          </button>
          {clipboardHistoryOn && (
            <button
              type="button"
              aria-label="Clipboard history"
              title="What you copied this week"
              className="rounded-full p-1 text-muted-foreground hover:bg-muted active:bg-pressed"
              onClick={() => runCommand('clipboard-history')}
            >
              <HistoryIcon className="size-3" />
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss clipboard"
            title="Dismiss clipboard"
            className="rounded-full p-1 text-muted-foreground hover:bg-muted active:bg-pressed"
            onClick={() => {
              api.clipboard.dismiss()
              dismissClipboardOffer()
            }}
          >
            <XIcon className="size-3" />
          </button>
        </div>
      )}

      {/* Focused nearly always, so a grey border rather than the brand colour, which read as an error in red (12.7). */}
      <div
        // The model menu sits over it, its width (ModelPicker).
        data-composer-box
        className={cn(
          'composer-box relative mx-auto max-w-reading border bg-card transition-[border-color,box-shadow]',
          dragging && 'border-brand bg-accent',
        )}
      >
        {mention.open ? (
          <MentionMenu items={mention.items} picked={mention.picked} onPick={mention.pick} onHover={mention.hover} />
        ) : skillMenu.open ? (
          <SkillMenu
            items={skillMenu.items}
            picked={skillMenu.picked}
            onPick={skillMenu.pick}
            onHover={skillMenu.hover}
          />
        ) : (
          slashMenu.length > 0 && (
            <SlashMenu groups={slashGroups} picked={slashPicked} onPick={pickSlash} onHover={setSlashIndex} />
          )
        )}
        {/* Grows and shrinks smoothly with the text and the attachments (12.14). */}
        <SmoothHeight>
          {format && (
            <div className="flex px-2.5 pt-2.5">
              <ReplyFormatChip
                name={format.name}
                onRemove={() => updateDraft(chatId, (d) => ({ ...d, format: null }))}
              />
            </div>
          )}
          {/* Always there, so the last chip can fade out too; chips come and go like menus (12.14). */}
          <div ref={chips} className={cn('flex flex-wrap gap-1.5 px-2.5', chipCount > 0 && 'pt-2.5')}>
            {pending.map((p) =>
              // A file ticked in a folder shows in the folder's chip, and a mentioned one as a link.
              p.inFolder !== undefined || p.mentioned ? null : p.input.kind === 'folder' ? (
                <FolderChip
                  key={p.key}
                  name={p.input.name}
                  files={pending.filter((f) => f.inFolder === p.key).length}
                  onOpen={p.folder ? () => setFolderPicker({ draft: chatId ?? '', key: p.key }) : undefined}
                  onRemove={() => remove(p.key)}
                />
              ) : (
                <AttachmentChip
                  key={p.key}
                  name={p.input.name}
                  imageUrl={p.url}
                  pdf={pdfs.sending(p, () => toggleText(p.key))}
                  document={p.input.document && { ...p.input.document, noPictures: p.input.noPictures }}
                  seesImages={seesImages(modelInfo)}
                  audio={p.input.audio}
                  page={p.input.page}
                  chat={p.input.chat}
                  skill={p.input.kind === 'skill'}
                  app={p.input.kind === 'app'}
                  waiting={p.waiting}
                  unseen={
                    p.input.kind === 'image' && !p.input.description && !seesImages(modelInfo)
                      ? {
                          model: modelInfo!.name,
                          onSwitch: () => useStore.getState().openPalette('model'),
                          ...(canDescribe ? { onDescribe: () => void describeDraftImage(chatId, p.key) } : {}),
                        }
                      : undefined
                  }
                  described={!!p.input.description}
                  actions={actionsOf(p)}
                  onRemove={() => remove(p.key)}
                />
              ),
            )}
          </div>

          <div className="relative">
            <ComposerEditor
              session={chatId ?? ''}
              inputRef={composerRef}
              value={text}
              placeholder={
                dragging
                  ? 'Drop to attach'
                  : busy
                    ? waitingCard
                      ? waitingCard.toolName === 'ExitPlanMode'
                        ? 'Or say what to change in its plan…'
                        : 'Or write your answer…'
                      : betweenSteps
                        ? 'Add to its next step…'
                        : 'Queue a message…'
                    : 'Ask anything…'
              }
              onChange={typed}
              onSelect={setCaret}
              onPaste={onPaste}
              attributes={{
                role: 'combobox',
                'aria-label': 'Message',
                'aria-multiline': 'true',
                'aria-expanded': String(mention.open || skillMenu.open || slashMenu.length > 0),
                ...(mention.open
                  ? { 'aria-controls': 'mention-menu' }
                  : skillMenu.open
                    ? { 'aria-controls': 'skill-menu' }
                    : slashMenu.length > 0
                      ? { 'aria-controls': 'slash-menu' }
                      : {}),
                ...(mention.open && mention.picked
                  ? { 'aria-activedescendant': mentionOptionId(mention.items.indexOf(mention.picked)) }
                  : skillMenu.open && skillMenu.picked
                    ? { 'aria-activedescendant': skillOptionId(skillMenu.picked) }
                    : slashPicked
                      ? { 'aria-activedescendant': slashOptionId(slashPicked) }
                      : {}),
                ...(linkedNames.length > 0 ? { 'aria-describedby': 'mention-links' } : {}),
              }}
              mentions={drawnMentions}
              onClick={(at, metaKey) => {
                if (metaKey && linkedNames.length > 0) openLinkAt(at)
              }}
              onKeyDown={(e: ComposerKey) => {
                if (e.nativeEvent.isComposing) return
                // The `@` and `$` menus have the arrows, ↩, Tab and Esc while they're open.
                if (mention.onKey(e)) return
                if (!mention.open && skillMenu.onKey(e)) return
                // The `/` menu has the arrows, ↩, Tab and Esc while it's open.
                if (slashMenu.length > 0 && !e.metaKey && !e.altKey && !e.ctrlKey) {
                  const move = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
                  if (move) {
                    e.preventDefault()
                    setSlashIndex((slashMenu.indexOf(slashPicked!) + move + slashMenu.length) % slashMenu.length)
                    return
                  }
                  if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
                    e.preventDefault()
                    pickSlash(slashPicked!)
                    return
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    setSlashClosed(true)
                    return
                  }
                }
                // In a code block, ↩ adds a line (closing a fence you've just opened) and Tab
                // indents; ⌫ at its top doesn't join the code onto the hidden fence. Lists too.
                const plain = !e.metaKey && !e.altKey && !e.ctrlKey
                const input = e.currentTarget
                const change =
                  e.key === 'Enter' && !e.shiftKey && plain
                    ? enterEdit(input.value, input.selectionStart, input.selectionEnd)
                    : e.key === 'Tab' && plain
                      ? indentEdit(input.value, input.selectionStart, input.selectionEnd, e.shiftKey)
                      : e.key === 'Backspace' && !e.shiftKey && !e.ctrlKey
                        ? backspaceEdit(input.value, input.selectionStart, input.selectionEnd)
                        : null
                if (change) {
                  e.preventDefault()
                  applyEdit(input, change)
                  return
                }
                if (e.key === 'Enter' && e.altKey && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
                  e.preventDefault()
                  void submit(false, true).catch((error: Error) => toast.error(error.message))
                  return
                }
                if (e.key === 'Enter' && !e.shiftKey && !e.metaKey) {
                  e.preventDefault()
                  void submit(false, false)
                }
                const step = e.key === 'ArrowUp' ? 'older' : e.key === 'ArrowDown' ? 'newer' : null
                if (step && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
                  const selection = { start: input.selectionStart, end: input.selectionEnd }
                  if (takesArrow(step, input.value, selection, history.current)) {
                    e.preventDefault()
                    void moveInHistory(input, step)
                    return
                  }
                  // Out of a code block, or into its code, past the fences you can't see.
                  const down = step === 'newer'
                  const out = input.leavesLine(down) && arrowEdit(input.value, selection.start, selection.end, down)
                  if (out) {
                    e.preventDefault()
                    applyEdit(input, out)
                  }
                }
              }}
            />
            {linkedNames.length > 0 && (
              // What the links show, for VoiceOver: the text box reads only `@ROADMAP.md`.
              <span id="mention-links" className="sr-only">
                {`Attached: ${linkedNames.map((name) => `${name}, ⌘-click to ${links.get(name)!.label}`).join('; ')}`}
              </span>
            )}
          </div>
        </SmoothHeight>

        <div className="flex items-center justify-between gap-0.5 px-2 pb-2">
          <AttachMenu />
          <div className="flex min-w-0 flex-1 items-center gap-0.5">
            <PersonaPicker />
            <ModelPicker />
            <AlongsidePicker />
            <WebToggle />
            <WorkToggle />
            <ModeChip />
            <McpPicker />
          </div>
          <TokenCounter chatId={chatId} />
          {/* Beside Send (Liam's list). Your own dictation app (12.25) types into the composer itself. */}
          {!dictationApp && (
            <MicButton
              chatId={chatId}
              // Words as you speak (12.25) go after what was there when you started; thrown away,
              // it's as it was.
              onHeard={(heard) => {
                const before = (spokenFrom.current ??= text)
                const words = heard ? [heard.said.trim(), heard.tentative.trim()].filter(Boolean).join(' ') : ''
                const next = !words ? before : before.trim() ? `${before.trimEnd()} ${words}` : words
                if (!heard) spokenFrom.current = null
                // Words as they come stay out of undo: the last of them is one ⌘Z (onText).
                undoNextChange(chatId, next, { kind: 'skip' })
                updateDraft(chatId, (draft) => ({ ...draft, text: next }))
              }}
              onText={(said) => {
                const spoken = spokenFrom.current
                const before = spoken ?? text
                const next = before.trim() ? `${before.trimEnd()} ${said}` : said
                spokenFrom.current = null
                // One ⌘Z takes back all you said, words as they came included. Most often the
                // words as they came were all of it, so the text doesn't change now: the editor is
                // told straight away.
                const input = composerElement()
                if (spoken !== null && input?.value === next) input.undoBackTo(spoken)
                else if (spoken !== null) undoNextChange(chatId, next, { kind: 'from', text: spoken })
                updateDraft(chatId, (draft) => ({ ...draft, text: next, spoken: true }))
                focusComposer()
              }}
            />
          )}
          {busy ? (
            <Button
              size="icon-sm"
              // Solid in the text colour, not grey: grey is how Send looks with nothing to send,
              // and red would sit beside the reply as an alarm the whole time it streams.
              className="rounded-full bg-foreground text-background hover:bg-foreground/85 active:bg-foreground/75"
              aria-label={`Stop${stopHint}`}
              title={`Stop${stopHint}`}
              onClick={() => runCommand('stop-reply')}
            >
              <SquareIcon className="size-3 fill-current" />
            </Button>
          ) : (
            <Button
              size="icon-sm"
              variant="brand"
              // Nothing to send: grey rather than a faded red (12.7).
              className="rounded-full disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100"
              aria-label="Send"
              title="Send (↩)"
              disabled={!text.trim() && pending.length === 0}
              onClick={() => void submit(false, false)}
            >
              <ArrowUpIcon className="size-4" />
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * What an `@` mention attaches as a link in the text rather than a chip: text and code files, and
 * folders. A PDF or Office file keeps its chip, for its pages, a scan being read and Send as text.
 */
const LINKED_KINDS = new Set<AttachmentKind>(['text', 'folder'])

const slashOptionId = (item: SlashItem): string =>
  item.kind === 'prompt'
    ? `slash-prompt-${item.prompt.id}`
    : item.kind === 'skill'
      ? `slash-skill-${item.skill.id.replace(/[^\w-]/g, '-')}`
      : item.kind === 'command'
        ? `slash-command-${item.command.slash.replace(/[^\w-]/g, '-')}`
        : item.kind === 'harness'
          ? `slash-harness-${item.command.name.replace(/[^\w-]/g, '-')}`
          : `slash-${item.name}`

/**
 * `/new <message>` from a chat that isn't new: the new chat's composer sends the message when it
 * shows. Set just before New chat runs, so no other composer sees it.
 */
let sendInNewChat: { before?: Draft } | null = null
/** The new chat's draft from before a `/new <message>` whose send stopped, back once that's gone. */
let beforeNewChat: Draft | null = null

/** An argument hint of up to 24 characters, cut with an ellipsis after. */
const shortHint = (hint: string): string => (hint.length > 24 ? `${hint.slice(0, 23)}…` : hint)

/**
 * The `/` menu above the composer, under headings until you type. The text box keeps the
 * keyboard; a click picks without taking it.
 */
function SlashMenu({
  groups,
  picked,
  onPick,
  onHover,
}: {
  groups: { heading: SlashHeading | null; items: SlashItem[] }[]
  picked: SlashItem | undefined
  onPick: (item: SlashItem) => void
  onHover: (index: number) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (picked) list.current?.querySelector(`#${slashOptionId(picked)}`)?.scrollIntoView({ block: 'nearest' })
  }, [picked])
  let index = 0
  return (
    <div
      ref={list}
      id="slash-menu"
      role="listbox"
      aria-label="Commands, saved prompts and skills"
      className="absolute right-0 bottom-full left-0 mb-2 max-h-72 origin-bottom animate-in overflow-y-auto rounded-xl border bg-popover p-1 shadow-lg fade-in-0 zoom-in-95 slide-in-from-bottom-1"
    >
      {groups.map(({ heading, items }) => (
        <div key={heading ?? 'all'} role="group" aria-label={heading ?? undefined}>
          {heading && (
            <div aria-hidden className="px-2.5 pt-1.5 pb-0.5 text-2xs font-medium text-muted-foreground">
              {heading}
            </div>
          )}
          {items.map((item) => {
            const at = index++
            const hint =
              item.kind === 'builtin'
                ? item.builtin.hint
                : item.kind === 'command' || item.kind === 'harness'
                  ? item.command.argumentHint
                  : undefined
            return (
              <div
                key={slashOptionId(item)}
                id={slashOptionId(item)}
                role="option"
                aria-selected={item === picked}
                onMouseDown={(e) => {
                  e.preventDefault()
                  onPick(item)
                }}
                onMouseMove={() => onHover(at)}
                className={cn(
                  'flex cursor-pointer items-baseline gap-2 rounded-lg px-2.5 py-1.5 text-sm',
                  item === picked && 'bg-accent',
                )}
              >
                <span className="shrink-0 font-medium">
                  /{item.kind === 'command' ? item.command.slash : item.name}
                  {hint && (
                    // A long hint (Claude Code's /code-review has a usage line) pushes the rest
                    // out.
                    <span className="font-normal text-muted-foreground"> {shortHint(hint)}</span>
                  )}
                </span>
                {item.kind === 'skill' && <span className="shrink-0 text-2xs text-brand">Skill</span>}
                {item.kind === 'harness' && <span className="shrink-0 text-2xs text-brand">Claude Code</span>}
                {item.kind === 'command' && <span className="shrink-0 text-2xs text-brand">{item.command.plugin}</span>}
                <span className="truncate text-xs text-muted-foreground">{item.title}</span>
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

/** Offers to load the skills pasted text names (`$review`), which otherwise go as text. */
function SkillsOffer({ names, onLoad, onDismiss }: { names: string[]; onLoad: () => void; onDismiss: () => void }) {
  const written = names.map(writtenSkill)
  const what = written.length <= 2 ? written.join(' and ') : `${written.length} skills`
  return (
    <div className="mx-auto mb-2 flex max-w-reading items-center gap-1.5">
      <button
        type="button"
        onClick={onLoad}
        className="flex min-w-0 items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs hover:border-brand"
      >
        <SparklesIcon className="size-3.5 shrink-0 text-brand" />
        <span className="truncate text-muted-foreground">Send {what}, named in what you pasted</span>
        <PlusIcon className="size-3.5 shrink-0" />
      </button>
      <button
        type="button"
        aria-label="Leave as text"
        title="Leave as text"
        className="rounded-full p-1 text-muted-foreground hover:bg-muted active:bg-pressed"
        onClick={onDismiss}
      >
        <XIcon className="size-3" />
      </button>
    </div>
  )
}

/** Offers the lines a path you pasted points at (`src/app.ts:30-40`), as a pasted link is offered as a page. */
function LinesOffer({ pasted, onAttach, onDismiss }: { pasted: string; onAttach: () => void; onDismiss: () => void }) {
  const lines = linkedLines(pasted)!
  return (
    <div className="mx-auto mb-2 flex max-w-reading items-center gap-1.5">
      <button
        type="button"
        onClick={onAttach}
        className="flex min-w-0 items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs hover:border-brand"
      >
        <FileCodeIcon className="size-3.5 shrink-0 text-brand" />
        <span className="truncate text-muted-foreground">
          Attach {rangeLabel(lines.range).toLowerCase()} of {lines.file}
        </span>
        <PlusIcon className="size-3.5 shrink-0" />
      </button>
      <button
        type="button"
        aria-label="Don’t attach the lines"
        title="Don’t attach the lines"
        className="rounded-full p-1 text-muted-foreground hover:bg-muted active:bg-pressed"
        onClick={onDismiss}
      >
        <XIcon className="size-3" />
      </button>
    </div>
  )
}

/**
 * Whether this chat came from acting on selected text with an action that replaces it, and its
 * last reply has finished, so ↩ can paste it over the selection.
 */
function useReplacing(chatId: string | null): boolean {
  return useStore((s) => {
    const last = chatId ? s.messages[chatId]?.at(-1) : undefined
    return (
      !!chatId &&
      s.selection?.chatId === chatId &&
      s.selection.replaces &&
      last?.role === 'assistant' &&
      last.status === 'complete'
    )
  })
}

/** Offers to put the reply where the selected text was, or copy it. Keep chatting to refine it first. */
function ReplaceBar() {
  const copyHint = useShortcutHint('copy-last-reply')
  return (
    <div className="mx-auto mb-2 flex max-w-reading items-center gap-1.5 text-xs">
      <Button size="sm" className="rounded-full" onClick={replaceSelection}>
        <ReplaceIcon /> Replace the selection ↩
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="rounded-full"
        aria-label={`Copy reply${copyHint}`}
        title={`Copy reply${copyHint}`}
        onClick={() => runCommand('copy-last-reply')}
      >
        <CopyIcon /> Copy
      </Button>
      <span className="truncate text-muted-foreground">or keep chatting to change it</span>
    </div>
  )
}

/**
 * Whether the chat's reply is between tool steps (9.5): a tool is waiting, running or about to, so
 * the model makes another call after, which a message from you can join. Not Claude Code's own
 * tools (9.12): it runs its loop itself, so a message waits for its reply to end.
 */
/**
 * Claude Code's own `/` commands for the chat's folder, once the menu first opens, while Claude Code
 * works there (the hammer on). Empty for any other model, or before it's asked.
 */
function useHarnessCommands(folder: string | null, asked: boolean): HarnessCommand[] {
  const chat = useCurrentChat()
  const model = useCurrentModel()
  const draftOn = useStore((s) => s.draftWorksInFolder)
  const on = chat ? chat.worksInFolder : draftOn
  const [list, setList] = useState<{ key: string; commands: HarnessCommand[] } | null>(null)
  const key =
    model && folder && on && providerKind(model.providerId) === 'claude-code' ? `${model.providerId}\n${folder}` : null
  useEffect(() => {
    if (!asked || !key || list?.key === key) return
    let current = true
    api.chats
      .harnessCommands(model!, folder!)
      .then((commands) => current && setList({ key, commands }))
      .catch(() => {})
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, key])
  return key && list?.key === key ? list.commands : []
}

/**
 * Codex's own skills for the chat's folder (its app-server's `skills/list`), once a `$` or / asks,
 * while Codex works there (the hammer on). Empty for any other model, or before it's asked.
 */
function useHarnessSkills(folder: string | null, asked: boolean): SkillInfo[] {
  const chat = useCurrentChat()
  const model = useCurrentModel()
  const draftOn = useStore((s) => s.draftWorksInFolder)
  const on = chat ? chat.worksInFolder : draftOn
  const [list, setList] = useState<{ key: string; skills: SkillInfo[] } | null>(null)
  const key =
    model && folder && on && providerKind(model.providerId) === 'codex' ? `${model.providerId}\n${folder}` : null
  // Asked again each time a `$` or / asks: main keeps the list, and asks Codex again if it failed.
  useEffect(() => {
    if (!asked || !key) return
    let current = true
    api.skills
      .harness(model!, folder!)
      .then((skills) => current && setList({ key, skills }))
      .catch(() => {})
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, key])
  return key && list?.key === key ? list.skills : []
}

/**
 * A harness's question or plan waiting on its card in the reply, which what you send answers.
 */
function useWaitingCard(chatId: string | null): ToolPart | null {
  return useStore((s) => {
    const last = chatId ? s.messages[chatId]?.at(-1) : undefined
    if (last?.role !== 'assistant' || last.status !== 'streaming') return null
    const waiting = last.parts.find(
      (p): p is ToolPart =>
        p.type === 'tool' &&
        p.state === 'awaiting-approval' &&
        (!!questionsOf(p.toolName, p.input) || (!!p.harness && p.toolName === 'ExitPlanMode')),
    )
    return waiting ?? null
  })
}

function useBetweenSteps(chatId: string | null): boolean {
  // Claude Code or Codex at work in the folder takes a message any time, into its running task.
  const chat = useCurrentChat()
  const harness =
    !!chat &&
    chat.id === chatId &&
    chat.worksInFolder &&
    !!chat.folder &&
    HARNESSES.includes(providerKind(chat.model.providerId))
  return useStore((s) => {
    const last = chatId ? s.messages[chatId]?.at(-1) : undefined
    return (
      last?.role === 'assistant' &&
      last.status === 'streaming' &&
      (harness ||
        last.parts.some(
          (p) =>
            p.type === 'tool' &&
            !p.provider &&
            !p.harness &&
            ['queued', 'running', 'awaiting-approval'].includes(p.state),
        ))
    )
  })
}

/**
 * A chat in Plan whose last reply has finished: its plan is there, nothing has changed, and Go ahead
 * puts the chat back to its default mode and says so. Claude Code asks on its plan's card
 * instead (ExitPlanMode), which does the same; this is for Codex, and a plan that ended without it.
 */
function PlanReady({ chatId }: { chatId: string }) {
  const chat = useCurrentChat()
  const last = useStore((s) => s.messages[chatId]?.at(-1))
  const send = useStore((s) => s.send)
  const setHarnessMode = useStore((s) => s.setHarnessMode)
  if (chat?.id !== chatId || chat.harnessMode !== 'plan' || !chat.worksInFolder) return null
  if (last?.role !== 'assistant' || last.status !== 'complete') return null
  return (
    <div className="mx-auto mb-2 flex max-w-reading">
      <div className="flex min-w-0 items-center gap-2 rounded-full border bg-card py-1 pr-1 pl-2.5 text-xs">
        <ListChecksIcon className="size-3.5 shrink-0 text-brand" />
        <span className="truncate text-muted-foreground">Planned, nothing changed yet</span>
        <Button
          size="xs"
          className="rounded-full"
          title="Back to the chat’s default mode, and tell it to go ahead"
          onClick={() => {
            void setHarnessMode(null).then(() => send('Go ahead with the plan.', [], chatId))
          }}
        >
          Go ahead
        </Button>
      </div>
    </div>
  )
}

/** What you sent between steps, until the model reads it before its next one (9.5). */
function SteerChip({ chatId }: { chatId: string }) {
  const text = useStore((s) => s.steering[chatId])
  if (!text) return null
  return (
    <div className="mx-auto mb-2 flex max-w-reading">
      <div
        title="The model reads it before its next step. If the reply finishes first, it's sent as a message; if it stops or fails, it comes back to the composer."
        className="flex min-w-0 items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs"
      >
        <ClockIcon className="size-3.5 shrink-0 text-brand" />
        <span className="shrink-0">Next step</span>
        <span className="truncate text-muted-foreground">{oneLine(text)}</span>
      </div>
    </div>
  )
}

/** A message you sent while the reply streams, waiting for it to finish. Click to edit it instead. */
function QueuedChip({ chatId }: { chatId: string }) {
  const queued = useQueued(chatId)
  const unqueueMessage = useStore((s) => s.unqueueMessage)
  if (!queued) return null
  const files = queued.attachments.length
  const preview = oneLine(queued.text) || `${files} attachment${files === 1 ? '' : 's'}`
  return (
    <div className="mx-auto mb-2 flex max-w-reading">
      <button
        type="button"
        title="Sends when the reply finishes. Click to edit it instead."
        aria-label={`Queued: ${preview}. Edit`}
        onClick={() => unqueueMessage(chatId)}
        className="flex min-w-0 items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs hover:border-brand"
      >
        <ClockIcon className="size-3.5 shrink-0 text-brand" />
        <span className="shrink-0">Queued</span>
        <span className="truncate text-muted-foreground">{preview}</span>
        {files > 0 && queued.text && <PaperclipIcon className="size-3 shrink-0 text-muted-foreground" />}
        <PencilIcon className="size-3 shrink-0" />
      </button>
    </div>
  )
}

/** The ways to attach something, from the paperclip: ⌘K's Attach commands, with their shortcuts. */
const ATTACH_ITEMS = [
  { id: 'attach-file', label: 'File…', icon: PaperclipIcon },
  { id: 'attach-clipboard', label: 'Clipboard', icon: ClipboardIcon },
  { id: 'attach-screenshot', label: 'Screenshot', icon: CameraIcon },
  { id: 'attach-page', label: 'Page…', icon: GlobeIcon },
  { id: 'attach-folder', label: 'Folder…', icon: FolderPlusIcon },
  { id: 'link-code', label: 'Code lines…', icon: TextSelectIcon },
  // Not an attachment, but it's what else goes with the message (6.34).
  { id: 'choose-shape', label: 'Reply shape…', icon: BracesIcon },
] as const

/**
 * The paperclip's menu. File… is first, so from the keyboard ↩ ↩ picks files. The keyboard goes
 * back to the composer afterwards, unless Page… opened ⌘K for the link.
 */
function AttachMenu() {
  const shortcuts = useStore((s) => s.settings?.windowShortcuts)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className={TOOLBAR_ICON} aria-label="Attach" title="Attach">
          <PaperclipIcon className={TOOLBAR_GLYPH} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="min-w-44"
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          if (!useStore.getState().palette) useStore.getState().focusComposer()
        }}
      >
        {ATTACH_ITEMS.map(({ id, label, icon: Icon }) => (
          <DropdownMenuItem key={id} onSelect={() => runCommand(id)}>
            <Icon />
            {label}
            {shortcuts?.[id] && <DropdownMenuShortcut>{formatShortcut(shortcuts[id])}</DropdownMenuShortcut>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * How many tokens the next request will be, shown near the limit: the chat as main last measured it, plus what you're
 * typing, against what the model can read. An estimate, counted as you type; nothing is sent.
 */
function TokenCounter({ chatId }: { chatId: string | null }) {
  const draft = useDraft(chatId)
  const { text } = draft
  const attachments = sentAttachments(draft)
  const chat = useCurrentChat()
  const models = useStore((s) => s.models)
  const size = useStore((s) => (s.contextSize && s.contextSize.chatId === chatId ? s.contextSize.size : null))
  const pdfs = usePdfSending(attachments)
  const modelInfo = useCurrentModelInfo()
  const count = composerCount({
    chat: size,
    draft: estimateDraft(
      text,
      attachments.map((a) => a.input),
      (i) => !!pdfs.sending(attachments[i]!)?.asFile,
      seesImages(modelInfo),
      searchOver(modelInfo?.limits),
      modelInfo?.limits?.imageTokens,
    ),
    modelName: modelName(models, chat?.model),
  })
  // Only once it's worth knowing: from 80% of what the model can read. ⌘K → Chat info has it any time.
  if (!count || count.level === 'ok') return null
  return (
    <span
      title={count.title}
      className={cn(
        'mr-2 shrink-0 text-2xs text-muted-foreground tabular-nums',
        count.level === 'near' && 'text-amber-700 dark:text-amber-400',
        count.level === 'over' && 'text-destructive',
      )}
    >
      {count.label}
    </span>
  )
}

/**
 * How each PDF in the composer will go, the way buildContext will send it (shared/pdf.ts): as the
 * file to a model that reads PDFs, up to its page limit, unless you chose its text. You can switch
 * one only where that changes how it goes.
 */
function usePdfSending(attachments: DraftAttachment[]): {
  sending: (attachment: DraftAttachment, onToggle?: () => void) => PdfSending | undefined
} {
  const model = useCurrentModel()
  const limit = useStore((s) => pdfPageLimit(s.models.find((m) => sameModel(m, model))))
  const scans = useStore((s) => s.scanProgress)
  const pdfs = attachments.filter((a) => a.input.kind === 'pdf')
  const info = (a: DraftAttachment): PdfInfo => a.input.pdf ?? { pages: 1, chars: 0 }
  const going = pdfsGoing(
    pdfs.map((a) => ({ ...info(a), asText: a.input.asText })),
    limit,
  )
  return {
    sending: (attachment, onToggle) => {
      const i = pdfs.indexOf(attachment)
      if (i === -1) return undefined
      const { asFile, why, canSwitch } = going[i]!
      return {
        ...info(attachment),
        asFile,
        why,
        limit,
        reading: scans[attachment.key],
        onToggle: canSwitch ? onToggle : undefined,
      }
    },
  }
}

/** Makes a composer edit (shared/composer-code.ts) as typing, so ⌘Z undoes it. */
function applyEdit(input: ComposerInput, change: ComposerEdit): void {
  // Only moving the cursor: nothing for ⌘Z to take back.
  if (change.from === change.to && !change.insert) input.setSelectionRange(change.selectStart, change.selectEnd)
  else input.replace(change.from, change.to, change.insert, change.selectStart, change.selectEnd)
}

/**
 * The shape the reply to this message has to fit, from the saved prompt that filled it in
 * (structured output). For this message only; × sends it as an ordinary one.
 */
function ReplyFormatChip({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <div
      className="flex max-w-full min-w-0 items-center gap-1 rounded-full border bg-muted py-0.5 pr-1 pl-2.5 text-xs"
      title="The reply will be JSON that fits this prompt’s shape, shown as a card"
    >
      <BracesIcon className="size-3 shrink-0 text-brand" />
      <span className="truncate">Reply as: {name}</span>
      <button
        type="button"
        aria-label="Send as an ordinary message"
        title="Send as an ordinary message"
        className="rounded-full p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
        onClick={onRemove}
      >
        <XIcon className="size-3" />
      </button>
    </div>
  )
}
