import type { ApiGroups } from '@shared/api'
import { githubPlace } from '@core/folders/github'
import { MERGE_METHOD_NAMES, type MergeMethod } from '@shared/merges'
import type { AppContext } from '../app-context'

/** Merge when green (15.6): asked for on the pull request chip, answered on the card. */
export const mergesApi = ({ merges, store }: AppContext): ApiGroups['merges'] => ({
  list: async () => merges.list(),
  request: async (chatId, folder, pr, below) => {
    if (typeof folder !== 'string' || !Number.isInteger(pr) || pr < 1) throw new Error('No pull request to merge.')
    const agreed = Array.isArray(below) ? below.filter((n) => Number.isInteger(n) && n > 0) : []
    if (!(await store.getChat(chatId))) throw new Error('That chat isn’t there any more.')
    const place = await githubPlace(folder)
    if (!place) throw new Error('This folder isn’t in a repo on GitHub.')
    return merges.request(chatId, folder, place.name, pr, { agreed })
  },
  cancel: async (id) => {
    merges.cancel(id)
  },
  setMethod: async (id, method: MergeMethod) => {
    if (!(method in MERGE_METHOD_NAMES)) return
    merges.setMethod(id, method)
  },
})
