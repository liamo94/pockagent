import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const cameFromApi = ({ cameFrom }: AppContext): ApiGroups['cameFrom'] => ({
  allow: () => cameFrom(true),
})
