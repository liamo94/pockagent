import { shortPath } from '@shared/folders'
import { Button } from '@/components/ui/button'
import { api, reportErrors } from '@/lib/api'
import { useStore } from '@/lib/store'
import { Row, Section } from './SettingsParts'

/**
 * Settings → Vault (11.11): the folder Export… saves notes to, one file each, with front matter
 * saying where they came from. None until you pick one; the first save asks too.
 */
export function VaultSettings() {
  const folder = useStore((s) => s.settings?.vaultFolder ?? null)
  const home = useStore((s) => s.home)
  return (
    <Section title="Vault">
      <Row
        label="Folder"
        hint={
          folder
            ? `${shortPath(folder, home)}. Export… → Save to vault adds a note; ⌘K → Saved… finds them`
            : 'Where Export… saves notes, one Markdown file each. An Obsidian vault works'
        }
      >
        <div className="flex shrink-0 gap-2">
          {folder && (
            <Button size="sm" variant="outline" onClick={() => reportErrors(api.vault.reveal())}>
              Show
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => reportErrors(api.vault.pick())}>
            {folder ? 'Change…' : 'Choose…'}
          </Button>
          {folder && (
            <Button
              size="sm"
              variant="outline"
              aria-label="Stop using this vault"
              onClick={() => reportErrors(api.settings.update({ vaultFolder: null }))}
            >
              Remove
            </Button>
          )}
        </div>
      </Row>
    </Section>
  )
}
