import type { AttachmentKind } from '@shared/types'

/** Extensions for the kinds of attachment whose name may not have one: a page's title, a folder's name. */
const EXTENSIONS: Record<string, string> = { 'text/markdown': 'md', 'text/plain': 'txt' }

/**
 * Extensions macOS runs, installs or follows when a file is opened rather than showing it: Terminal
 * runs a `.command`, a `.webloc` opens what it points at, Installer opens a `.pkg`. A name from a
 * page title, a link or a dropped file could end in one, so a copy we write gets `.txt` after it.
 */
const RUNS = new Set(
  (
    'command tool terminal fileloc inetloc webloc afploc ftploc mailloc newsloc vncloc url ' +
    'app action workflow service jar jnlp pkg mpkg dmg mobileconfig shortcut prefpane saver osax kext'
  ).split(' '),
)

/** Characters that flip text direction, which can make "evil‮fdp.command" look like it ends in .pdf. */
const BIDI = /[‎‏‪-‮⁦-⁩]/g

/**
 * A safe name to write an attachment to disk as: the last part of a name like `app/src/a.ts`,
 * without characters macOS or Finder trip on, and with an extension when it has none and its type
 * says one (a page titled "How we ship" becomes "How we ship.md"). A page is always `.md`, whatever
 * its title ends in, and a name ending in an extension macOS would run gets `.txt` after it, so
 * opening the copy in its app shows it rather than running it.
 */
export function attachmentFileName(name: string, mediaType: string, kind?: AttachmentKind): string {
  const base =
    (name.split('/').pop() ?? '')
      .replace(BIDI, '')
      .replace(/[:\\\0]/g, '-')
      .replace(/^\.+/, '')
      .replace(/[.\s]+$/, '')
      .trim()
      .slice(0, 200) || 'Attachment'
  const extension = EXTENSIONS[mediaType]
  const named =
    kind === 'page' || kind === 'chat' || kind === 'skill'
      ? /\.md$/i.test(base)
        ? base
        : `${base}.md`
      : extension && !/\.\w{1,5}$/.test(base)
        ? `${base}.${extension}`
        : base
  return runs(named) ? `${named}.txt` : named
}

/** Whether macOS would run, install or follow a file with this name when it's opened. */
export const runs = (name: string): boolean => RUNS.has(/\.([^./]+)$/.exec(name)?.[1]?.toLowerCase() ?? '')
