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
        below={!!folder}
        hint={
          folder
            ? `${shortPath(folder, home)}. Export… → Save to your vault adds a note; ⌘K → Saved… finds them`
            : 'Where Export… saves notes, one Markdown file each. An Obsidian vault works'
        }
      >
        <div className="flex shrink-0 gap-2">
          {folder && (
            <Button
              size="md"
              variant="outline"
              aria-label="Show the vault folder in Finder"
              title="Show the vault folder in Finder"
              onClick={() => reportErrors(api.vault.reveal())}
            >
              Show
            </Button>
          )}
          <Button
            size="md"
            variant="outline"
            aria-label={folder ? 'Change the vault folder…' : 'Choose a vault folder…'}
            title={folder ? 'Change the vault folder…' : 'Choose a vault folder…'}
            onClick={() => reportErrors(api.vault.pick())}
          >
            {folder ? 'Change…' : 'Choose…'}
          </Button>
          {folder && (
            <Button
              size="md"
              variant="destructive-outline"
              // Only forgets the folder: the notes in it stay.
              aria-label="Remove the vault folder, keeping its notes"
              title="Remove the vault folder, keeping its notes"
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
