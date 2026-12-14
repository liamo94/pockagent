import type { ApiGroups } from '@shared/api'
import type { BookmarkTarget } from '@shared/types'
import type { AppContext } from '../app-context'

/** A bookmark's target as the window sent it, checked. */
function checkedTarget(sent: unknown): BookmarkTarget {
  const { kind, id } = (sent ?? {}) as Record<string, unknown>
  if ((kind === 'message' || kind === 'image') && typeof id === 'string') return { kind, id }
  throw new Error('That isn’t something to bookmark.')
}

/** Bookmarks (11.12): kept on the message or image itself, in the chat store. */
export const bookmarksApi = ({ store, chats }: AppContext): ApiGroups['bookmarks'] => ({
  list: () => store.listBookmarks(),
  set: (target, on) => chats.setBookmark(checkedTarget(target), on === true),
})
