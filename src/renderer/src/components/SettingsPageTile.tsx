import type { ReactNode } from 'react'
import {
  AudioLinesIcon,
  ChartColumnIcon,
  FolderKanbanIcon,
  InfoIcon,
  KeyboardIcon,
  KeyRoundIcon,
  LockIcon,
  MessageSquareIcon,
  PaletteIcon,
  Settings2Icon,
  WrenchIcon,
} from 'lucide-react'
import type { SettingsPageId } from '@shared/settings-pages'
import { cn } from '@/lib/utils'

const PAGE_ICONS: Record<SettingsPageId, ReactNode> = {
  providers: <KeyRoundIcon />,
  chat: <MessageSquareIcon />,
  projects: <FolderKanbanIcon />,
  appearance: <PaletteIcon />,
  shortcuts: <KeyboardIcon />,
  tools: <WrenchIcon />,
  audio: <AudioLinesIcon />,
  usage: <ChartColumnIcon />,
  privacy: <LockIcon />,
  general: <Settings2Icon />,
  about: <InfoIcon />,
}

/**
 * The pages about models, pockagent's own business, in its red; the app's housekeeping in grey
 * (12.29), as System Settings colours its pages' tiles.
 */
const BRAND_PAGES: SettingsPageId[] = ['providers', 'chat', 'tools', 'audio']

/** A page's icon on a coloured tile (12.29): small in the list, larger at the top of the page. */
export function PageTile({ id, large = false }: { id: SettingsPageId; large?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center text-white [&_svg]:text-white',
        BRAND_PAGES.includes(id) ? 'bg-brand' : 'bg-zinc-500 dark:bg-zinc-600',
        large ? 'size-9 rounded-lg [&_svg]:size-5' : 'size-5 rounded-[5px] [&_svg]:size-3.5',
      )}
    >
      {PAGE_ICONS[id]}
    </span>
  )
}
