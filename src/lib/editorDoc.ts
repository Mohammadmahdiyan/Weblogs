import type { ZipEntry } from './zip.ts'

/**
 * The pure part of the article editor (`/editor`): folder names, the text of `index.md`, and the files of the .zip
 * that the editor hands over. Nothing here touches the page, so it is tested on its own.
 */

/** A folder name is the address of the article: only `a-z`, `0-9`, `-` and `_` (see the README, «افزودن مقاله»). */
export const SEGMENT_PATTERN = /^[a-z0-9_-]+$/

export const isValidSegment = (name: string): boolean => SEGMENT_PATTERN.test(name)

/** Sanitizes each keystroke or paste while preserving the caret's logical position. */
export function sanitizeSegmentWhileTyping(value: string, caret: number): { value: string; caret: number } {
  const sanitize = (text: string) =>
    [...text].map((character) => {
      if (character === ' ') return '-'
      const lower = character.toLowerCase()
      return /^[a-z0-9_-]$/.test(lower) ? lower : ''
    })
  const safeValue = sanitize(value).join('')
  const safeCaret = sanitize(value.slice(0, caret)).join('').length
  return { value: safeValue, caret: safeCaret }
}

/** Turns whatever was typed into a valid folder name: lower case, spaces and dots become `-`, everything else goes. */
export function normalizeSegment(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[\s.]+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** A file name that is safe next to `index.md`; `taken` are the names already used (a counter is added to stay unique). */
export function safeFileName(name: string, taken: ReadonlySet<string> = new Set()): string {
  const dot = name.lastIndexOf('.')
  const extension = dot > 0 ? name.slice(dot).toLowerCase().replace(/[^a-z0-9.]/g, '') : ''
  const base = (dot > 0 ? name.slice(0, dot) : name).replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'file'
  let candidate = `${base}${extension}`
  for (let counter = 2; taken.has(candidate); counter += 1) candidate = `${base}-${counter}${extension}`
  return candidate
}

export interface ArticleSettings {
  /** The name of the blog: the first `# ` line. The only required setting. */
  title: string
  tags: string[]
  suggestions: string[]
  description: string
  readingTime: string
  /** `show: false`: not on the published site. */
  hidden: boolean
  lang: '' | 'fa' | 'en' | 'ar'
  dir: '' | 'rtl' | 'ltr'
  coverEmbed: string
  /** `https://…` address of the cover image (a cover FILE is added as `cover.<ext>` instead). */
  cover: string
}

export const emptySettings = (): ArticleSettings => ({
  title: '',
  tags: [],
  suggestions: [],
  description: '',
  readingTime: '',
  hidden: false,
  lang: '',
  dir: '',
  coverEmbed: '',
  cover: '',
})

/** Parse a local `index.md` back into the editor. Unknown frontmatter keys are ignored. */
export function parseMarkdownDocument(markdown: string): { settings: ArticleSettings; body: string } {
  const settings = emptySettings()
  let body = markdown.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  if (body.startsWith('---\n')) {
    const end = body.indexOf('\n---', 4)
    if (end >= 0) {
      const frontmatter = body.slice(4, end).replace(/\r/g, '')
      body = body.slice(end + 4).replace(/^\r?\n/, '')
      let inSuggestions = false
      for (const rawLine of frontmatter.split('\n')) {
        const line = rawLine.trimEnd()
        if (/^suggestions\s*:/.test(line)) {
          inSuggestions = true
          continue
        }
        if (inSuggestions && /^ {2}- /.test(rawLine)) {
          settings.suggestions.push(readYamlScalar(rawLine.replace(/^ {2}- /, '').trim()))
          continue
        }
        if (inSuggestions && rawLine && !rawLine.startsWith(' ')) inSuggestions = false
        const match = /^([A-Za-z]+):\s*(.*)$/.exec(line)
        if (!match) continue
        const [, key, raw] = match
        const value = readYamlScalar(raw)
        if (key === 'tags' && raw.trim().startsWith('[') && raw.trim().endsWith(']')) settings.tags = parseYamlList(raw.trim())
        else if (key === 'description') settings.description = value
        else if (key === 'readingTime') settings.readingTime = value
        else if (key === 'show') settings.hidden = value === 'false'
        else if (key === 'lang' && (value === 'fa' || value === 'en' || value === 'ar')) settings.lang = value
        else if (key === 'dir' && (value === 'rtl' || value === 'ltr')) settings.dir = value
        else if (key === 'coverEmbed') settings.coverEmbed = value
        else if (key === 'cover') settings.cover = value
      }
    }
  }
  const titleLine = body.match(/(?:^|\n)#\s+(.+)$/m)
  if (titleLine) {
    settings.title = titleLine[1].trim()
    body = body.replace(/^\s*#\s+.+(?:\r?\n)?/, '').trimStart()
  }
  return { settings, body }
}

function readYamlScalar(value: string): string {
  const trimmed = value.trim()
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    try {
      return trimmed.startsWith('"') ? JSON.parse(trimmed) as string : trimmed.slice(1, -1).replace(/''/g, "'")
    } catch {
      return trimmed.slice(1, -1)
    }
  }
  return trimmed
}

function parseYamlList(value: string): string[] {
  const inner = value.slice(1, -1).trim()
  if (!inner) return []
  const values: string[] = []
  let current = ''
  let quote = ''
  for (let index = 0; index < inner.length; index += 1) {
    const char = inner[index]
    if ((char === '"' || char === "'") && quote === char) quote = ''
    else if (!quote && (char === '"' || char === "'")) quote = char
    else if (char === ',' && !quote) {
      values.push(readYamlScalar(current))
      current = ''
      continue
    }
    current += char
  }
  if (current.trim()) values.push(readYamlScalar(current))
  return values
}

/** A YAML scalar: plain when that is safe, otherwise double-quoted (JSON strings are valid YAML). */
function scalar(value: string): string {
  const risky =
    /[:#,[\]{}&*!|>'"%@`]/.test(value) || /^\s|\s$|^[-?]/.test(value) || /^(true|false|null|yes|no|on|off|~)$/i.test(value) || /^[\d.+-]+$/.test(value)
  return risky ? JSON.stringify(value) : value
}

/** The frontmatter block: only the settings that were filled in (`tags` is always there, as `[]` when empty). */
export function buildFrontmatter(settings: ArticleSettings): string {
  const lines = [`tags: [${settings.tags.map((tag) => scalar(tag)).join(', ')}]`]
  if (settings.suggestions.length > 0) {
    lines.push('suggestions:', ...settings.suggestions.map((suggestion) => `  - ${scalar(suggestion)}`))
  }
  if (settings.description.trim()) lines.push(`description: ${JSON.stringify(settings.description.trim().replace(/\s+/g, ' '))}`)
  if (settings.readingTime.trim() && Number(settings.readingTime) > 0) lines.push(`readingTime: ${Number(settings.readingTime)}`)
  if (settings.hidden) lines.push('show: false')
  if (settings.lang) lines.push(`lang: ${scalar(settings.lang)}`)
  if (settings.dir) lines.push(`dir: ${settings.dir}`)
  if (settings.coverEmbed.trim()) lines.push(`coverEmbed: ${JSON.stringify(settings.coverEmbed.trim())}`)
  if (settings.cover.trim()) lines.push(`cover: ${JSON.stringify(settings.cover.trim())}`)
  return `---\n${lines.join('\n')}\n---`
}

/** The whole `index.md`: frontmatter, then `# title`, then the text. */
export function buildMarkdown(settings: ArticleSettings, body: string): string {
  const title = settings.title.trim().replace(/\s+/g, ' ')
  return `${buildFrontmatter(settings)}\n\n# ${title}\n\n${body.trim()}\n`
}

export interface ExportInput {
  /** `media` or `books`: the folder of `content/` the article goes to. */
  collection: string
  /** The folders below it, down to the one that holds the article folder. */
  path: readonly string[]
  /** The article's own folder (the one with `index.md` in it). */
  folder: string
  markdown: string
  /** Files that sit next to `index.md` (pictures, videos, `cover.jpg` …). */
  assets: readonly { name: string; data: Uint8Array }[]
}

/** `content/<collection>/<folders…>/<folder>` */
export const articleDirectory = (input: Pick<ExportInput, 'collection' | 'path' | 'folder'>): string =>
  ['content', input.collection, ...input.path, input.folder].join('/')

/** The files of the zip: `content/<collection>/<folders…>/<folder>/index.md`, and the assets next to it. */
export function exportEntries(input: ExportInput): ZipEntry[] {
  const directory = articleDirectory(input)
  return [
    { path: `${directory}/index.md`, data: new TextEncoder().encode(input.markdown) },
    ...input.assets.map((asset) => ({ path: `${directory}/${asset.name}`, data: asset.data })),
  ]
}

export const zipFileName = (folder: string): string => `${folder}.zip`

// ───────────────────────────── the existing folders (to choose where the new article goes)

/** Folders that already exist below `path`: the proper prefixes of the article slugs (article folders themselves are not parents). */
export function childFolders(slugs: readonly string[], path: readonly string[]): string[] {
  const articles = new Set(slugs)
  const found = new Set<string>()
  for (const slug of slugs) {
    const parts = slug.split('/')
    // Something below `path` with at least one more level under it (otherwise it is an article, not a folder).
    if (parts.length <= path.length + 1 || !path.every((segment, index) => parts[index] === segment)) continue
    const child = parts[path.length]
    if (!articles.has(parts.slice(0, path.length + 1).join('/'))) found.add(child)
  }
  return [...found].sort((first, second) => first.localeCompare(second))
}

/** Would `…/<path>/<folder>` overwrite an article that exists? */
export const articleExists = (slugs: readonly string[], path: readonly string[], folder: string): boolean =>
  slugs.includes([...path, folder].join('/'))
