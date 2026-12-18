import { createFileTreeIconResolver, getBuiltInSpriteSheet } from '@pierre/trees'
import {
  AudioLinesIcon,
  BookOpenIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  FileTypeIcon,
  FilmIcon,
  PresentationIcon,
  type LucideIcon,
} from 'lucide-react'

/**
 * A coloured icon for a file from its name, as T3 Code's `@` menu has. Code and config files take
 * Pierre's file tree icons (@pierre/trees, Apache-2.0); documents, video and audio, which Pierre
 * draws as a plain page, take a Lucide icon in a colour instead, as T3 Code does too.
 */

/** The colours, each a `--file-icon-*` variable in styles.css. Pierre's palette. */
export type FileIconHue =
  | 'gray'
  | 'red'
  | 'vermilion'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'teal'
  | 'cyan'
  | 'blue'
  | 'indigo'
  | 'purple'
  | 'pink'
  | 'mauve'

export type FileIconSpec = { hue: FileIconHue } & ({ symbol: string } | { Icon: LucideIcon })

const resolver = createFileTreeIconResolver('complete')

// Each of Pierre's icons' colours, from its own stylesheet.
const pierreHues: Record<string, FileIconHue> = {
  agents: 'gray',
  astro: 'purple',
  babel: 'yellow',
  bash: 'green',
  biome: 'blue',
  bootstrap: 'indigo',
  browserslist: 'yellow',
  bun: 'mauve',
  c: 'blue',
  claude: 'orange',
  cpp: 'blue',
  csharp: 'purple',
  css: 'indigo',
  database: 'purple',
  docker: 'blue',
  drizzle: 'green',
  elixir: 'purple',
  eslint: 'indigo',
  git: 'vermilion',
  go: 'cyan',
  graphql: 'pink',
  html: 'orange',
  image: 'pink',
  javascript: 'yellow',
  'javascript-test': 'red',
  json: 'orange',
  kotlin: 'pink',
  markdown: 'green',
  mcp: 'teal',
  mise: 'purple',
  npm: 'red',
  nuxt: 'green',
  objc: 'vermilion',
  oxc: 'cyan',
  pnpm: 'orange',
  postcss: 'red',
  prettier: 'teal',
  prisma: 'cyan',
  'prisma-legacy': 'indigo',
  python: 'blue',
  react: 'cyan',
  rolldown: 'vermilion',
  ruby: 'red',
  rust: 'orange',
  sass: 'pink',
  svelte: 'red',
  svg: 'orange',
  svgo: 'green',
  swift: 'orange',
  table: 'teal',
  tailwind: 'cyan',
  terraform: 'indigo',
  typescript: 'blue',
  'typescript-test': 'red',
  vite: 'purple',
  vitest: 'green',
  vscode: 'blue',
  vue: 'green',
  wasm: 'indigo',
  webpack: 'blue',
  yml: 'red',
  zig: 'orange',
  zip: 'orange',
}

const pdf: FileIconSpec = { Icon: FileTypeIcon, hue: 'red' }
const text: FileIconSpec = { Icon: FileTextIcon, hue: 'blue' }
const spreadsheet: FileIconSpec = { Icon: FileSpreadsheetIcon, hue: 'green' }
const slides: FileIconSpec = { Icon: PresentationIcon, hue: 'orange' }
const book: FileIconSpec = { Icon: BookOpenIcon, hue: 'indigo' }
const video: FileIconSpec = { Icon: FilmIcon, hue: 'purple' }
const audio: FileIconSpec = { Icon: AudioLinesIcon, hue: 'pink' }
const image: FileIconSpec = { symbol: 'file-tree-builtin-image', hue: 'pink' }

const byExtension: Record<string, FileIconSpec> = {
  pdf,
  ...Object.fromEntries(['doc', 'docx', 'odt', 'rtf', 'pages'].map((e) => [e, text])),
  ...Object.fromEntries(['xls', 'xlsx', 'ods', 'csv', 'tsv', 'numbers'].map((e) => [e, spreadsheet])),
  ...Object.fromEntries(['ppt', 'pptx', 'odp', 'key'].map((e) => [e, slides])),
  epub: book,
  ...Object.fromEntries(['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'].map((e) => [e, video])),
  ...Object.fromEntries(['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'opus', 'aiff'].map((e) => [e, audio])),
  heic: image,
  heif: image,
}

/** The icon for a file, from the last part of its path. */
export function fileIcon(path: string): FileIconSpec {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : ''
  const ours = byExtension[extension]
  if (ours) return ours
  const { name: symbol, token } = resolver.resolveIcon('file-tree-icon-file', name)
  return { symbol, hue: (token ? pierreHues[token] : undefined) ?? 'gray' }
}

/** Puts Pierre's icons in the page once, for `<use href="#…">` to draw from. */
export function addFileIconSprite(): void {
  if (document.getElementById('file-icon-sprite')) return
  const sprite = document.createElement('div')
  sprite.id = 'file-icon-sprite'
  // Not hidden: an icon drawn from a hidden sheet loses its masks.
  sprite.setAttribute('aria-hidden', 'true')
  sprite.style.cssText = 'position: absolute; width: 0; height: 0; overflow: hidden'
  sprite.innerHTML = getBuiltInSpriteSheet('complete')
  document.body.prepend(sprite)
}
