import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const clipboardApi = ({ clipboard }: AppContext): ApiGroups['clipboard'] => ({
  take: () => clipboard.take(),
  link: () => clipboard.link(),
  text: () => clipboard.text(),
  write: (text) => clipboard.writeText(text),
  writeImage: (png) => clipboard.writeImage(png),
  dismiss: () => void clipboard.dismiss(),
})
