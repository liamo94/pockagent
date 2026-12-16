import { createContext, useContext } from 'react'

/**
 * The id of the Settings row a control sits in (SettingsParts' Row), so a switch or a value menu
 * can be named by the row's label (12.32). VoiceOver said a bare "off, switch" or "Forever, menu
 * button" on Tab: the row's group name isn't read when Tab lands inside it.
 */
export const RowLabel = createContext<string | undefined>(undefined)

/** `aria-labelledby` for a control in a row: the row's label, then `own` (its value), if given. */
export function useRowLabelledBy(own?: string): string | undefined {
  const row = useContext(RowLabel)
  return row && [row, own].filter(Boolean).join(' ')
}
