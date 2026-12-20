import { PlayIcon, SquareIcon } from 'lucide-react'
import type { Settings } from '@shared/settings'
import { OPENAI_VOICES, READ_SPEEDS, READERS, speedName, TRY_IT, type Reader } from '@shared/speech'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useMacVoices } from '@/lib/speech'
import { readAloud, useStore } from '@/lib/store'
import { MenuButton } from './MenuButton'
import { Row } from './SettingsParts'
import { locale } from '@shared/locale'

/** What Try it reads as, so its button knows it's the one reading. */
const TRY_ID = 'settings-try-reader'

/** A choice of `options` in a menu, as Settings' other choices are. */
function Choice<T extends string | number>({
  value,
  options,
  name,
  onChange,
  label,
  groups,
}: {
  value: T
  options: readonly T[]
  name: (option: T) => string
  onChange: (value: T) => void
  label: string
  /** Options under headings, for a long list (Mac voices by language). */
  groups?: { heading: string; options: T[] }[]
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <MenuButton aria-label={`${label}: ${name(value)}`}>{name(value)}</MenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[50vh] overflow-y-auto">
        <DropdownMenuRadioGroup
          value={String(value)}
          onValueChange={(v) => onChange(options.find((o) => String(o) === v)!)}
        >
          {(groups ?? [{ heading: '', options: [...options] }]).map((group, i) => (
            <div key={group.heading || i}>
              {i > 0 && <DropdownMenuSeparator />}
              {group.heading && (
                <DropdownMenuLabel className="text-xs text-muted-foreground">{group.heading}</DropdownMenuLabel>
              )}
              {group.options.map((option) => (
                <DropdownMenuRadioItem key={String(option)} value={String(option)}>
                  {name(option)}
                </DropdownMenuRadioItem>
              ))}
            </div>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** macOS's sound-effect voices, which read a reply as a song or a bubble: left out of the list. */
const NOVELTY = new Set([
  'Bad News',
  'Bahh',
  'Bells',
  'Boing',
  'Bubbles',
  'Cellos',
  'Good News',
  'Jester',
  'Organ',
  'Superstar',
  'Trinoids',
  'Whisper',
  'Wobble',
  'Zarvox',
])

/** A voice's name without the language its heading says: "Eddy", not "Eddy (English (United States))". */
const shortName = (name: string): string => name.replace(/\s*\(.*\)\s*$/, '')

/** A Mac voice's language, named in yours: "English (United Kingdom)". */
const languageName = (lang: string): string => new Intl.DisplayNames(locale(), { type: 'language' }).of(lang) ?? lang

/**
 * Settings → Audio's reader (12.25): this Mac's voices, any one installed and free, or OpenAI's on
 * your key; how fast; and Try it, which reads a line in that voice.
 */
export function ReaderSettings({
  settings,
  update,
}: {
  settings: Settings
  update: (patch: Partial<Settings>) => void
}) {
  const voices = useMacVoices().filter((v) => !NOVELTY.has(v.name))
  const hasOpenAI = useStore((s) => s.providers.some((p) => p.id === 'openai' && p.connected))
  // In development, Mock stands in without a key, with a silent voice.
  const hasMock = useStore((s) => s.providers.some((p) => p.id === 'mock' && p.connected))
  const trying = useStore((s) => s.speakingId === TRY_ID)
  // Your Mac's language first, then the rest by name; each language's voices together.
  const mine = locale() ?? 'en'
  const closeness = (lang: string): number => (lang === mine ? 0 : lang.split('-')[0] === mine.split('-')[0] ? 1 : 2)
  const languages = [...new Set(voices.map((v) => v.lang))].sort(
    (a, b) => closeness(a) - closeness(b) || languageName(a).localeCompare(languageName(b), locale()),
  )
  const SYSTEM = ''
  const macVoices = [SYSTEM, ...voices.map((v) => v.name)]
  return (
    <>
      <Row
        label="Read aloud with"
        hint={
          settings.reader === 'mac'
            ? 'Free and offline, in any voice on this Mac'
            : hasOpenAI
              ? 'An AI voice, OpenAI’s gpt-realtime-2.1-mini, about 2.5 cents a minute, on your key'
              : 'Needs an OpenAI key, in Settings → Providers'
        }
      >
        <Choice<Reader>
          label="Read aloud with"
          value={settings.reader}
          options={['mac', 'openai']}
          name={(r) => READERS[r]}
          onChange={(reader) => update({ reader })}
        />
      </Row>
      <Row
        label="Voice"
        hint={
          settings.reader === 'mac'
            ? 'More voices: System Settings → Accessibility → Spoken Content → System voice → Manage voices'
            : 'OpenAI’s voices, each in every language'
        }
      >
        {settings.reader === 'mac' ? (
          <Choice<string>
            label="Voice"
            value={settings.macVoice ?? SYSTEM}
            options={macVoices}
            name={(v) => (v === SYSTEM ? 'System voice' : shortName(v))}
            onChange={(v) => update({ macVoice: v === SYSTEM ? null : v })}
            groups={[
              { heading: '', options: [SYSTEM] },
              ...languages.map((lang) => ({
                heading: languageName(lang),
                options: voices.filter((v) => v.lang === lang).map((v) => v.name),
              })),
            ]}
          />
        ) : (
          <Choice<string>
            label="Voice"
            value={settings.openaiVoice}
            options={OPENAI_VOICES}
            name={(v) => v[0]!.toUpperCase() + v.slice(1)}
            onChange={(v) => update({ openaiVoice: v as Settings['openaiVoice'] })}
          />
        )}
      </Row>
      <Row label="Speed">
        <div className="flex items-center gap-1.5">
          <Choice<number>
            label="Speed"
            value={settings.readSpeed}
            options={READ_SPEEDS}
            name={speedName}
            onChange={(readSpeed) => update({ readSpeed })}
          />
          <Button
            size="md"
            variant="outline"
            disabled={settings.reader === 'openai' && !hasOpenAI && !hasMock}
            onClick={() => readAloud(TRY_ID, TRY_IT)}
          >
            {trying ? <SquareIcon className="size-3" /> : <PlayIcon className="size-3.5" />}
            {trying ? 'Stop' : 'Try it'}
          </Button>
        </div>
      </Row>
    </>
  )
}
