import { useEffect, useState } from 'react'
import { AUDIO_SERVICES, TRANSCRIBER_IDS, TRANSCRIBERS, type AudioService, type Transcriber } from '@shared/dictation'
import type { Settings } from '@shared/settings'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { api, reportErrors } from '@/lib/api'
import { MenuButton } from './MenuButton'
import { Row } from './SettingsParts'

/**
 * Settings → Audio's transcriber (7.7, 12.25): this Mac, OpenAI, or a service you bring with its own
 * key (ElevenLabs, Deepgram, Groq), or your own server's address; and your own dictation app instead
 * of pockagent's mic. The same one writes what you say and audio you attach.
 */
export function DictationSettings({
  settings,
  update,
}: {
  settings: Settings
  update: (patch: Partial<Settings>) => void
}) {
  const [keys, setKeys] = useState<Record<AudioService, string | null> | null>(null)
  const load = (): void => reportErrors(api.voice.serviceKeys().then(setKeys))
  useEffect(load, [])
  const chosen = settings.transcriber
  const service = (AUDIO_SERVICES as Transcriber[]).includes(chosen) ? (chosen as AudioService) : null
  const about = TRANSCRIBERS[chosen]
  return (
    <>
      <Row
        label="Transcribe with"
        hint={`${about.about}. It writes what you say, and audio you attach${service && service !== 'custom' && keys && !keys[service] ? '. Add its key below' : ''}`}
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <MenuButton aria-label={`Transcribe with: ${about.name}`}>{about.name}</MenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuRadioGroup value={chosen} onValueChange={(v) => update({ transcriber: v as Transcriber })}>
              {TRANSCRIBER_IDS.map((id, i) => (
                <div key={id}>
                  {/* Yours to bring, below the two pockagent has. */}
                  {i === 2 && <DropdownMenuSeparator />}
                  <DropdownMenuRadioItem value={id}>
                    <span className="flex-1">{TRANSCRIBERS[id].name}</span>
                    {TRANSCRIBERS[id].live && <span className="text-2xs text-muted-foreground">Live</span>}
                  </DropdownMenuRadioItem>
                </div>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </Row>
      {service && service !== 'custom' && (
        <ServiceKey service={service} hint={keys?.[service] ?? null} onSaved={load} />
      )}
      {service === 'custom' && (
        <CustomServer settings={settings} update={update} hint={keys?.custom ?? null} onSaved={load} />
      )}
      <Row
        label="Use your own dictation app"
        hint="macOS Dictation, or an app like Superwhisper. pockagent’s mic goes, and ⌘⇧D starts macOS Dictation"
      >
        <Switch checked={settings.dictationApp} onCheckedChange={(dictationApp) => update({ dictationApp })} />
      </Row>
    </>
  )
}

/** A service's key: its last four characters once saved, and where to get one. */
function ServiceKey({ service, hint, onSaved }: { service: AudioService; hint: string | null; onSaved: () => void }) {
  const [key, setKey] = useState('')
  const name = TRANSCRIBERS[service].name
  const save = (value: string | null): void =>
    reportErrors(
      api.voice.setServiceKey(service, value).then(() => {
        setKey('')
        onSaved()
      }),
    )
  return (
    <Row
      label={service === 'custom' ? 'Server key, if it needs one' : `${name} key`}
      hint={hint ? `Key ending ${hint}, kept in your Keychain` : 'Kept in your Keychain, and only sent to it'}
      below
    >
      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault()
          if (key.trim()) save(key)
        }}
      >
        <Input
          type="password"
          aria-label={`${name} key`}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder={hint ? 'A new key replaces it' : 'Paste its key'}
          className="h-control-md font-mono text-xs"
        />
        <Button type="submit" size="md" disabled={!key.trim()}>
          Save
        </Button>
        {hint ? (
          <Button type="button" size="md" variant="outline" onClick={() => save(null)}>
            Remove
          </Button>
        ) : (
          TRANSCRIBERS[service].keyUrl && (
            <Button
              type="button"
              size="md"
              variant="outline"
              onClick={() => reportErrors(api.window.openLink(TRANSCRIBERS[service].keyUrl!))}
            >
              Get a key
            </Button>
          )
        )}
      </form>
    </Row>
  )
}

/** Your own server: where it is, the model to ask for, and a key if it wants one. */
function CustomServer({
  settings,
  update,
  hint,
  onSaved,
}: {
  settings: Settings
  update: (patch: Partial<Settings>) => void
  hint: string | null
  onSaved: () => void
}) {
  const saved = settings.customTranscription
  const [url, setUrl] = useState(saved.url)
  const [model, setModel] = useState(saved.model)
  const changed = url.trim() !== saved.url || model.trim() !== saved.model
  return (
    <>
      <Row
        label="Server"
        hint="Its address up to /v1, and its model. whisper.cpp’s server: http://localhost:8080/v1"
        below
      >
        <form
          className="flex flex-wrap gap-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            update({ customTranscription: { url: url.trim(), model: model.trim() } })
          }}
        >
          <Input
            aria-label="Server address"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="http://localhost:8080/v1"
            className="h-control-md min-w-48 flex-1 font-mono text-xs"
          />
          <Input
            aria-label="Model"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="whisper-1"
            className="h-control-md w-36 font-mono text-xs"
          />
          <Button type="submit" size="md" disabled={!changed || !url.trim()}>
            Save
          </Button>
        </form>
      </Row>
      <ServiceKey service="custom" hint={hint} onSaved={onSaved} />
    </>
  )
}
