import { useEffect, useState } from 'react'
import { Toaster } from '@/components/ui/sonner'
import { Button } from '@/components/ui/button'
import { EscStopsReading, ReadingPill } from '@/components/ReadingAloud'
import { TitleTips } from '@/components/TitleTips'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useShortcuts } from '@/hooks/useShortcuts'
import { formatShortcut } from '@/lib/format'
import { composerElement, hasAnyProvider, useBusy, useCurrentChat, useCurrentMessages, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { addMessageFont } from '@/lib/fonts'
import { TEXT_SIZE_TOASTER } from '@/lib/commands'
import { useWindowMotion } from '@/lib/window-motion'
import { useDarkMode } from '@/lib/dark-mode'
import { useDragUnderDialogs } from '@/lib/drag-under-dialogs'
import { LOOK_VARIABLES, lookOf, lookVariables } from '@shared/custom-themes'
import { AttachmentTextDialog } from './components/AttachmentTextDialog'
import { WhatsNewDialog } from './components/WhatsNewDialog'
import { NameSpeakersDialog } from './components/NameSpeakersDialog'
import { ImportDialog } from './components/ImportDialog'
import { ReplyAnnouncer } from './components/ReplyAnnouncer'
import { RestoreDialog } from './components/RestoreDialog'
import { CommandPalette } from './components/CommandPalette'
import { Composer, TOASTS_ID } from './components/Composer'
import { FindBar } from './components/FindBar'
import { FolderPicker } from './components/FolderPicker'
import { LinkCodeDialog } from './components/LinkCodeDialog'
import { Header } from './components/Header'
import { InspectorView } from './components/InspectorView'
import { UsageView } from './components/UsageView'
import { ToolLogView } from './components/ToolLogView'
import { Mascot } from './components/Mascot'
import { MessageList } from './components/MessageList'
import { QuickView } from './components/QuickView'
import { SettingsView } from './components/SettingsView'
import { ChatListDialog, Sidebar } from './components/Sidebar'
import { Suggestions } from './components/Suggestions'
import { RememberDialog } from './components/Memory'
import { RecoveryCodeDialog, RecoveryNudge, useRecoveryNudge } from './components/RecoveryCode'
import { PinDialog } from './components/Pins'
import { SystemPromptDialog } from './components/SystemPromptDialog'
import { Welcome } from './components/Welcome'

/** The composer's height with nothing above it, in either window (about 84 px). */
const USUAL_COMPOSER = '5.25rem'

function EmptyChat() {
  const paletteKeys = useStore((s) => s.settings?.windowShortcuts['open-palette'])
  const temporary = useStore((s) => s.draftTemporary && !s.currentChatId)
  const chatId = useStore((s) => s.currentChatId)
  const typing = useTyping()
  const nudge = useRecoveryNudge()
  const nudging = nudge.asking && !temporary
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Above the greeting, which centres in the room left, so a small window has both. Not in a
          temporary chat. */}
      {nudging && (
        <div className="flex shrink-0 justify-center px-4 pt-3">
          <RecoveryNudge later={nudge.later} />
        </div>
      )}
      <div
        className={cn(
          'flex flex-1 flex-col items-center justify-center gap-1 p-6 text-center text-muted-foreground',
          // A window too short for both keeps the card, rather than the greeting under the composer.
          nudging && '[@media(max-height:480px)]:invisible',
        )}
        // The composer lies over the bottom of an empty chat (ChatView), so this keeps room for one of
        // its usual height and is centred the same whatever the composer holds (Liam).
        style={{ paddingBottom: `calc(${USUAL_COMPOSER} + 1.5rem)` }}
      >
        {/* The mascot and greeting stay where a usual new chat has them (Liam): the block is centred,
          so the temporary line's height is matched by an unseen copy above. */}
        {temporary && <TemporaryNote hidden />}
        {/* It pops in as each empty chat opens, blinks now and then, and watches you type (Liam). */}
        <Mascot
          key={chatId ?? ''}
          className="mb-3 w-12 animate-in duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] fade-in-0 zoom-in-80"
          incognito={temporary}
          lively
          looking={typing}
        />
        <p className="font-medium text-foreground">What can I help with?</p>
        {temporary && <TemporaryNote />}
        {/* Two short lines, not one across the expanded window. */}
        <p className="max-w-[60ch] text-xs text-balance">
          Paste or drop images, PDFs, documents, audio, video and text files, a folder or a link.
          {paletteKeys && ` ${formatShortcut(paletteKeys)} finds old chats.`}
        </p>
        <Suggestions chatId={chatId} />
      </div>
    </div>
  )
}

/**
 * True while you type in the composer, and for a second after. Keys only: dictation, a suggestion
 * or a draft put back after a failed send change the text too, but nobody typed them.
 */
function useTyping(): boolean {
  const [typing, setTyping] = useState(false)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const onInput = (event: Event): void => {
      if (!event.isTrusted || !(event.target instanceof Node) || !composerElement()?.element.contains(event.target)) return
      setTyping(true)
      clearTimeout(timer)
      timer = setTimeout(() => setTyping(false), 1000)
    }
    document.addEventListener('input', onInput)
    return () => {
      document.removeEventListener('input', onInput)
      clearTimeout(timer)
    }
  }, [])
  return typing
}

function TemporaryNote({ hidden }: { hidden?: boolean }) {
  return (
    <p aria-hidden={hidden} className={cn('mb-1 max-w-[60ch] text-xs', hidden && 'invisible')}>
      Temporary: not saved or searched, and gone once you leave it.
    </p>
  )
}

/**
 * In place of the composer in a worker's chat (hand_off): it only shows what the worker did, for
 * the chat that handed off to it, which is where you carry on.
 */
function WorkerNote({ parentId }: { parentId: string | null }) {
  const parent = useStore((s) => s.chats.find((c) => c.id === parentId) ?? null)
  return (
    <div className="mx-auto mb-3 flex w-full max-w-reading items-center gap-2 px-4 text-xs text-muted-foreground">
      <span className="min-w-0 flex-1">
        A worker’s chat: what it did for {parent ? `“${parent.title}”` : 'another chat'}. It asks for your answers
        there.
      </span>
      {parent && (
        <Button size="sm" variant="outline" onClick={() => useStore.getState().openChat(parent.id)}>
          Back to that chat
        </Button>
      )}
    </div>
  )
}

function ChatView() {
  const messages = useCurrentMessages()
  const chat = useCurrentChat()
  const chatId = useStore((s) => s.currentChatId)
  const busy = useBusy(chatId)
  const findOpen = useStore((s) => s.findOpen)
  // A chat that isn't in memory yet (never opened, or forgotten) loads in a moment: show nothing
  // meanwhile rather than flash the new-chat greeting.
  const loading = useStore((s) => !!s.currentChatId && !s.messages[s.currentChatId])
  const empty = !loading && messages.length === 0
  return (
    // A container, so the reading column grows with the pane (`max-w-reading`, styles.css) and
    // wide tables size themselves by it.
    <div className="@container/chat relative flex min-w-0 flex-1 flex-col">
      {findOpen && messages.length > 0 && <FindBar />}
      {loading ? <div className="flex-1" /> : empty ? <EmptyChat /> : <MessageList messages={messages} />}
      {/* In an empty chat the composer lies over the bottom of the window, out of the layout, so
          what it holds (the chip of the app you came from, attachments, a long draft) can't move
          the greeting (Liam: closing the chip pushed it down). With messages it takes its room. */}
      <div className={empty ? 'absolute inset-x-0 bottom-0' : 'relative'}>
        <ReadingPill />
        {chat?.handOff ? <WorkerNote parentId={chat.startedFrom} /> : <Composer busy={busy} chatId={chatId} />}
      </div>
    </div>
  )
}

// Toasts come up from the bottom, just above the composer (12.5), or the window's edge without one.
const TOAST_BOTTOM = 'calc(var(--composer-height, 8px) + 16px)'
// The header is 44px (h-11).
const TEXT_SIZE_TOP = 52

export function App() {
  const ready = useStore((s) => s.ready)
  const view = useStore((s) => s.view)
  const expanded = useStore((s) => s.expanded)
  const resizing = useStore((s) => s.resizing)
  const sidebarHidden = useStore((s) => s.sidebarHidden)
  const theme = useStore((s) => s.settings?.theme ?? 'pockagent')
  const accent = useStore((s) => s.settings?.accent ?? 'theme')
  const customThemes = useStore((s) => s.settings?.customThemes)
  const macAccent = useStore((s) => s.macAccent)
  const textSize = useStore((s) => s.settings?.textSize ?? 100)
  const messageFont = useStore((s) => s.settings?.messageFont ?? 'system')
  const density = useStore((s) => s.settings?.density ?? 'comfortable')
  const providers = useStore((s) => s.providers)
  const quick = useStore((s) => s.quick)
  const welcome = useStore((s) => s.welcome)
  const dark = useDarkMode()
  // Its fields, not the object: settings make a new one on every change.
  const { base, accent: lookAccent, tint, link } = lookOf(theme, accent, customThemes ?? [])
  const motion = useWindowMotion()
  useShortcuts()
  useDragUnderDialogs()

  useEffect(() => {
    document.documentElement.dataset.theme = base
    document.documentElement.classList.toggle('dark', dark)
  }, [base, dark])
  // An accent colour, or your own theme's tint and links (shared/custom-themes.ts), over the theme.
  useEffect(() => {
    const root = document.documentElement
    for (const name of LOOK_VARIABLES) root.style.removeProperty(name)
    const style = getComputedStyle(root)
    const look = { base, accent: lookAccent, tint, link }
    const vars = lookVariables(look, (name) => style.getPropertyValue(name), dark, macAccent)
    for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value)
    // For Mermaid, which redraws its diagrams when this changes.
    const key = Object.values(vars).join(' ')
    if (key) root.dataset.accent = key
    else delete root.dataset.accent
  }, [base, lookAccent, tint, link, macAccent, dark])
  // Settings → Appearance (12.18): styles.css scales the type, sets messages' font and tightens rows.
  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--text-scale', String(textSize / 100))
    root.dataset.messageFont = messageFont
    addMessageFont(messageFont)
    root.dataset.density = density
  }, [textSize, messageFont, density])

  if (!ready) return null
  const hasKey = hasAnyProvider(providers)
  // Nothing connected, or partway through the welcome's steps (12.16).
  const welcoming = !hasKey || welcome !== null

  // Shrunk for a quick answer or acting on selected text: only the answer view, which shows toasts
  // itself, since one would cover it.
  if (quick) {
    return (
      <TooltipProvider delayDuration={500}>
        <TitleTips />
        <QuickView />
        <ReplyAnnouncer />
        <EscStopsReading />
      </TooltipProvider>
    )
  }

  return (
    <TooltipProvider delayDuration={500}>
      {/* Every `title` as the app's own tooltip: macOS shows few of them in this window. */}
      <TitleTips />
      {/* Grows in as the window opens and shrinks a little as it hides (12.12). ⌘⇧E's morph copies
          its colour and corners for the panel it draws (main/morph.ts). */}
      <div data-window-panel className="flex h-full flex-col overflow-hidden rounded-xl bg-background" style={motion}>
        {/* ⌘⇧E fades this out, and fades it in with the new layout once the panel has its new size. */}
        <div
          className={cn(
            'flex min-h-0 flex-1 flex-col transition-opacity ease-out',
            resizing ? 'opacity-0 duration-[70ms]' : 'duration-[120ms]',
          )}
        >
          {/* The sidebar runs the window's full height with a top row of its own, and the header
              is over the chat only (Liam): its title, Folder and Temporary read as the chat's. */}
          <div className="flex min-h-0 flex-1">
            {expanded && !sidebarHidden && !welcoming && view === 'chat' && <Sidebar />}
            <div className="flex min-w-0 flex-1 flex-col">
              <Header />
              <div className="flex min-h-0 flex-1">
                {view === 'settings' ? (
                  <SettingsView />
                ) : view === 'inspector' ? (
                  <InspectorView />
                ) : view === 'usage' ? (
                  <UsageView />
                ) : view === 'tool-log' ? (
                  <ToolLogView />
                ) : welcoming ? (
                  <Welcome />
                ) : (
                  <ChatView />
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
      <CommandPalette />
      {/* The small window has no room for the sidebar, so ⌘\ shows the chat list as a modal (Liam). */}
      <ChatListDialog available={!expanded && !welcoming && view === 'chat'} />
      <SystemPromptDialog />
      <LinkCodeDialog />
      <RecoveryCodeDialog />
      <PinDialog />
      <RememberDialog />
      <FolderPicker />
      <AttachmentTextDialog />
      <WhatsNewDialog />
      <NameSpeakersDialog />
      <ImportDialog />
      <RestoreDialog />
      <ReplyAnnouncer />
      <EscStopsReading />
      {/* Where the composer is reaches the toasts through this box (Composer.tsx); it takes no room. */}
      <div id={TOASTS_ID} className="contents">
        <Toaster
          theme={dark ? 'dark' : 'light'}
          position="bottom-center"
          offset={{ bottom: TOAST_BOTTOM }}
          mobileOffset={{ bottom: TOAST_BOTTOM }}
          // One pill at a time: a new toast takes the place of the last (Liam, 17 December). Six
          // seconds, not Sonner's four, so Undo and Try again can be reached; pointing holds it.
          visibleToasts={1}
          duration={6000}
        />
        {/* The text size says itself quietly, top right under the header, for just over a second. */}
        <Toaster
          id={TEXT_SIZE_TOASTER}
          theme={dark ? 'dark' : 'light'}
          position="top-right"
          offset={{ top: TEXT_SIZE_TOP, right: 12 }}
          mobileOffset={{ top: TEXT_SIZE_TOP, right: 12 }}
          visibleToasts={1}
          duration={1200}
          toastOptions={{ className: 'toast-quiet' }}
        />
      </div>
    </TooltipProvider>
  )
}
