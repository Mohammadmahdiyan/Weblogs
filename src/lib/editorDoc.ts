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

export interface ParsedMarkdownFile {
  settings: ArticleSettings
  body: string
  extraFrontmatter: string[]
  pageCount?: number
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

/** Hand-written parser for local Markdown frontmatter. It avoids dependencies and keeps unknown YAML blocks intact. */
export function parseMarkdownFile(markdown: string): ParsedMarkdownFile {
  const settings = emptySettings()
  const extraFrontmatter: string[] = []
  let pageCount: number | undefined
  let body = markdown.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')

  if (body.startsWith('---\n') || body === '---') {
    const end = body.indexOf('\n---', 4)
    if (end >= 0) {
      const frontmatter = body.slice(4, end).replace(/\r/g, '')
      body = body.slice(end + 4).replace(/^(?:\r?\n)+/, '')
      const lines = frontmatter.split('\n')
      const known = new Set(['tags', 'suggestions', 'description', 'readingTime', 'show', 'lang', 'dir', 'coverEmbed', 'cover', 'pageCount'])
      let index = 0
      while (index < lines.length) {
        const line = lines[index]
        const match = /^([A-Za-z][A-Za-z0-9_-]*)\s*:/.exec(line)
        if (!match) {
          index += 1
          continue
        }
        const key = match[1]
        if (!known.has(key)) {
          const block = [line]
          index += 1
          while (index < lines.length && !/^([A-Za-z][A-Za-z0-9_-]*)\s*:/.test(lines[index])) {
            block.push(lines[index])
            index += 1
          }
          extraFrontmatter.push(block.join('\n'))
          continue
        }
        const raw = line.slice(match[0].length).trim()
        if (key === 'tags') {
          settings.tags = parseYamlList(raw)
        } else if (key === 'suggestions') {
          index += 1
          while (index < lines.length) {
            const item = /^ {2}-\s*(.*)$/.exec(lines[index]) ?? /^-\s*(.*)$/.exec(lines[index])
            if (!item) break
            settings.suggestions.push(readYamlScalar(item[1].trim()))
            index += 1
          }
          continue
        } else if (key === 'description') {
          settings.description = readYamlScalar(raw)
        } else if (key === 'readingTime') {
          settings.readingTime = /^\d+$/.test(raw) ? String(Number(raw)) : ''
        } else if (key === 'show') {
          settings.hidden = readYamlScalar(raw).toLowerCase() === 'false'
        } else if (key === 'lang' && (raw === 'fa' || raw === 'en' || raw === 'ar')) {
          settings.lang = raw
        } else if (key === 'dir' && (raw === 'rtl' || raw === 'ltr')) {
          settings.dir = raw
        } else if (key === 'coverEmbed') {
          settings.coverEmbed = readYamlScalar(raw)
        } else if (key === 'cover') {
          settings.cover = readYamlScalar(raw)
        } else if (key === 'pageCount') {
          const parsedCount = Number(raw)
          if (Number.isInteger(parsedCount) && parsedCount > 0) pageCount = parsedCount
        }
        index += 1
      }
    }
  }

  const titleLine = body.match(/(?:^|\n)#\s+(.+)$/m)
  if (titleLine) {
    settings.title = titleLine[1].trim()
    body = body.replace(/^\s*#\s+.+(?:\r?\n)?/, '').trimStart()
  }
  return pageCount === undefined
    ? { settings, body, extraFrontmatter }
    : { settings, body, extraFrontmatter, pageCount }
}

/** Parse a local `index.md` back into the editor. Unknown frontmatter keys are ignored. */
export function parseMarkdownDocument(markdown: string): { settings: ArticleSettings; body: string } {
  const parsed = parseMarkdownFile(markdown)
  return { settings: parsed.settings, body: parsed.body }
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
export function buildFrontmatter(settings: ArticleSettings, pageCount?: number, extraFrontmatter: readonly string[] = []): string {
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
  if (pageCount !== undefined && pageCount > 0) lines.push(`pageCount: ${pageCount}`)
  for (const block of extraFrontmatter) {
    const trimmed = block.trimEnd()
    if (trimmed) lines.push(trimmed)
  }
  return `---\n${lines.join('\n')}\n---`
}

/** The whole `index.md`: frontmatter, then `# title`, then the text. */
export function buildMarkdown(settings: ArticleSettings, body: string, pageCount?: number, extraFrontmatter: readonly string[] = []): string {
  const title = settings.title.trim().replace(/\s+/g, ' ')
  return `${buildFrontmatter(settings, pageCount, extraFrontmatter)}\n\n# ${title}\n\n${body.trim()}\n`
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
  /** New editor stickers copied into src/emojis/. */
  emojiAssets?: readonly { name: string; data: Uint8Array }[]
  emojiRegistrySource?: string
  /** Book-only page bodies. Objects keep an optional title and a custom page number. */
  pages?: readonly (string | BookPageDraft)[]
  /** Optional media copied below each book page directory. */
  pageAssets?: readonly { name: string; data: Uint8Array }[]
}

/** `content/<collection>/<folders…>/<folder>` */
export const articleDirectory = (input: Pick<ExportInput, 'collection' | 'path' | 'folder'>): string =>
  ['content', input.collection, ...input.path, input.folder].join('/')

export interface BookPageDraft {
  number: number
  label?: string
  body: string
}

export interface AddedEmoji {
  key: string
  file: string
}

export function buildEmojiRegistrySource(existing: Readonly<Record<string, string>>, added: readonly AddedEmoji[]): string {
  const entries = new Map<string, string>()
  for (const [key, file] of Object.entries(existing)) entries.set(key, file)
  for (const item of added) entries.set(item.key, item.file)
  const escape = (value: string) => value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
  const lines = [...entries].map(([key, file]) => `  '${escape(key)}': '${escape(file)}',`)
  return [
    '/**',
    " * Stickers available in articles. Write the emoji itself (😂) or `{name}` in Markdown.",
    " * Supported files: svg, png, jpg, jpeg, webp, gif.",
    ' */',
    'export const emojis: Readonly<Record<string, string>> = {',
    ...lines,
    '}',
    '',
  ].join('\n')
}

/** The files of the zip: `content/<collection>/<folders…>/<folder>/index.md`, and the assets next to it. */
export function exportEntries(input: ExportInput): ZipEntry[] {
  const directory = articleDirectory(input)
  return [
    { path: `${directory}/index.md`, data: new TextEncoder().encode(input.markdown) },
    ...input.assets.map((asset) => ({ path: `${directory}/${asset.name}`, data: asset.data })),
    ...(input.pages ?? []).map((page, index) => {
      if (typeof page === 'string') {
        return {
          path: `${directory}/pages/${index + 1}.md`,
          data: new TextEncoder().encode(page),
        }
      }
      const label = page.label?.trim()
      const text = label ? `---\ntitle: ${JSON.stringify(label)}\n---\n\n${page.body.trim()}\n` : `${page.body.trim()}\n`
      return {
        path: `${directory}/pages/${page.number}.md`,
        data: new TextEncoder().encode(text),
      }
    }),
    ...(input.pageAssets ?? []).map((asset) => ({ path: `${directory}/pages/${asset.name}`, data: asset.data })),
    ...(input.emojiAssets ?? []).map((asset) => ({ path: `src/emojis/${asset.name}`, data: asset.data })),
    ...(input.emojiRegistrySource ? [{ path: 'src/emojis/emojis.ts', data: new TextEncoder().encode(input.emojiRegistrySource) }] : []),
  ]
}

export function nextPageNumber(pages: readonly (number | BookPageDraft | { number: number })[]): number {
  if (pages.length === 0) return 1
  const numbers = pages.map((page) => typeof page === 'number' ? page : page.number)
  const highest = Math.max(...numbers)
  const last = typeof pages[pages.length - 1] === 'number'
    ? (pages[pages.length - 1] as number)
    : (pages[pages.length - 1] as { number: number }).number
  return Math.max(last + 1, highest + 1)
}

export function renumberPagesAfterDelete<T extends string | BookPageDraft>(pages: readonly T[], deletedIndex: number): T[] {
  if (deletedIndex < 0 || deletedIndex >= pages.length) return [...pages]
  const wasContiguous = pages.every((page, index) => typeof page === 'string' || page.number === index + 1)
  const next = pages.filter((_page, index) => index !== deletedIndex)
  if (typeof next[0] !== 'object' || !wasContiguous) return next
  return next.map((page, index) => typeof page === 'string'
    ? page
    : ({ ...((page as unknown as BookPageDraft)), number: index + 1 }) as T) as T[]
}

export function reorderPage<T extends string | BookPageDraft>(pages: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (fromIndex < 0 || fromIndex >= pages.length || toIndex < 0 || toIndex >= pages.length || fromIndex === toIndex) return [...pages]
  const next = [...pages]
  const [page] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, page)
  return next
}

/** Best-effort reverse of build-content's public media URLs for the editor. */
export function reversePublishedMediaUrls(markdown: string, collection: string, slug: string): string {
  const slugPattern = slug.split('/').map((segment) => encodeURIComponent(segment)).join('/')
  const escapedSlug = slugPattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`/(?:${collection}|(?:media|books)-media)/${escapedSlug}/(?:pages/)?([^?#\\s)\\]}"']+)`, 'g')
  return markdown.replace(pattern, (_match, file: string) => `./${file}`)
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

/** Map text selected in rendered Markdown back to its source span, skipping inline/block syntax. */
export function sourceRangeForRenderedText(markdown: string, selected: string): [number, number] | null {
  const sourceIndexes: number[] = []
  let visible = ''
  let lineStart = true
  for (let index = 0; index < markdown.length;) {
    if (lineStart) {
      const prefix = /^(?: {0,3}#{1,6} +| {0,3}> ?| {0,3}(?:[-+*]|\d+[.)]) +)/.exec(markdown.slice(index))?.[0]
      if (prefix) { index += prefix.length; continue }
    }
    if (markdown[index] === '\n') { visible += '\n'; sourceIndexes.push(index); index += 1; lineStart = true; continue }
    lineStart = false
    const marker = ['**', '__', '~~', '||', '=='].find((token) => markdown.startsWith(token, index))
    if (marker) { index += marker.length; continue }
    if (markdown[index] === '<') {
      const end = markdown.indexOf('>', index + 1)
      if (end >= 0) { index = end + 1; continue }
    }
    if (markdown[index] === '[' && markdown.indexOf('](', index + 1) >= 0) { index += 1; continue }
    if (markdown.startsWith('](', index)) {
      const end = markdown.indexOf(')', index + 2)
      if (end >= 0) { index = end + 1; continue }
    }
    const character = markdown[index]
    visible += character
    sourceIndexes.push(index)
    index += 1
  }
  const needle = selected.trim()
  if (!needle) return null
  const found = visible.indexOf(needle)
  if (found < 0) return null
  const last = found + needle.length - 1
  return [sourceIndexes[found], sourceIndexes[last] + 1]
}

/** Escape pasted plain text so Markdown-looking input stays literal when rendered. */
export function escapePlainTextForMarkdown(text: string): string {
  return text.split('\n').map((line) => {
    const listMarker = /^(\s*(?:\d+|[۰-۹]+)[.)]\s+|\s*[-*+]\s+)/.exec(line)
    if (!listMarker) return line.replace(/[\\`*_{}\x5B\x5D()#+.!|>~-]/g, '\\$&')
    const marker = listMarker[0]
    const content = line.slice(marker.length).replace(/[\\`*_{}\x5B\x5D()#+.!|>~-]/g, '\\$&')
    return `${marker}${content}`
  }).join('\n')
}
