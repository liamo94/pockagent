import { allTags, tagName, type TagInfo } from '@shared/tags'
import { Button } from '@/components/ui/button'
import { useInlineEdit } from '@/hooks/useInlineEdit'
import { useStore } from '@/lib/store'
import { InlineEdit } from './InlineEdit'
import { Row, Section } from './SettingsParts'

/**
 * Settings → Tags (11.2): every tag your chats have, with how many, to rename or delete. A tag
 * exists while a chat has it, so there's nothing to add here: ⌘K's Tag chat… makes one.
 */
export function TagsSettings() {
  const chats = useStore((s) => s.chats)
  const tags = allTags(chats)
  return (
    <Section title="Tags">
      {tags.length === 0 && <Row label="No tags yet" hint="⌘K → Tag chat… gives a chat one" />}
      {tags.map((tag) => (
        <TagRow key={tag.name} tag={tag} />
      ))}
    </Section>
  )
}

function TagRow({ tag }: { tag: TagInfo }) {
  const renameTag = useStore((s) => s.renameTag)
  const deleteTag = useStore((s) => s.deleteTag)
  const rename = useInlineEdit(
    tag.name,
    (typed) => {
      const name = tagName(typed)
      if (name && name !== tag.name) renameTag(tag.name, name)
    },
    { check: (draft) => (tagName(draft) ? draft : null) },
  )
  const count = `${tag.chats} chat${tag.chats === 1 ? '' : 's'}`
  return (
    <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
      {rename.draft !== null ? (
        <InlineEdit edit={rename} autoFocus aria-label={`Rename the tag ${tag.name}`} className="min-w-0 flex-1" />
      ) : (
        <div className="min-w-0">
          <div className="truncate">#{tag.name}</div>
          <div className="text-xs text-muted-foreground">{count}</div>
        </div>
      )}
      <div className="flex shrink-0 gap-2">
        {rename.draft === null && (
          <Button
            size="md"
            variant="outline"
            aria-label={`Rename #${tag.name}`}
            title={`Rename #${tag.name}`}
            onClick={rename.start}
          >
            Rename
          </Button>
        )}
        <Button
          size="md"
          variant="destructive-outline"
          aria-label={`Delete #${tag.name}`}
          title={`Delete #${tag.name}`}
          onClick={() => deleteTag(tag.name)}
        >
          Delete
        </Button>
      </div>
    </div>
  )
}
