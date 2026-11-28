/*
  Daily story (the ring in the header).

  Author flow: put files in `story/` (home), `content/media/story/`, or `content/books/story/`, then publish
  the matching scope. Expired scopes are removed by `npm run cleanStory`; a build ignores yesterday's story.

  ONE FILE = ONE STORY (a segment of the progress bar). Files are shown in name order (numbers sort naturally):
    index.md                   → one story
    index.md index1.md index2.md → three stories
  A story file is ordinary Markdown (text, **bold**, quotes, ||spoilers||, images, links …) and scrolls when it is
  long. Pictures it uses (`![](./photo.jpg)`) live in /story too. A picture file no .md uses becomes a story by
  itself (full-screen picture).

  Optional frontmatter in a story file:
    show: false          the story ring is not shown at all that day (the files are still deleted after the day)
    blog: <article>/<section>   show a section of a blog article instead of the file's own text, e.g.
                         blog: غدیر ، عید سیاسی/شاید بگویند      (article title or folder name / heading text)
                         The same line alone as the file's whole text works too.
    seconds: 12          how long this story stays (default: automatic from the text length)

  State lives in content/story-state.json because the folders are wiped.
*/
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import matter from 'gray-matter'
import type { ArticleMeta } from '../../src/lib/types.ts'
import { STORY_SCOPES, type StoryData, type StoryScope, type StorySlide } from '../../src/lib/story.ts'
import { isTestFolder } from './blog.ts'
import { encodeMediaPath, isAbsoluteUrl, normalizeMediaPath, prepareVideoForBrowser } from './media.ts'

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const storyRoot = path.join(projectRoot, 'story')
export const storyStateFile = path.join(projectRoot, 'content', 'story-state.json')
const storyMediaRoot = path.join(projectRoot, 'public', 'story-media')
export const storyDirectories: Record<StoryScope, string> = {
  home: storyRoot,
  media: path.join(projectRoot, 'content', 'media', 'story'),
  books: path.join(projectRoot, 'content', 'books', 'story'),
}
export const storyLegacyStateFiles = {
  media: path.join(projectRoot, 'content', 'media-story-state.json'),
  books: path.join(projectRoot, 'content', 'books-story-state.json'),
}

const STORY_TIME_ZONE = 'Asia/Tehran'
/** Iran has no daylight saving time since 2022, so the offset is fixed. */
const STORY_UTC_OFFSET = '+03:30'
const imageExtensions = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.svg'])
const mediaCacheRoot = path.join(projectRoot, '.cache', 'media')

// ───────────────────────── dates ─────────────────────────

/** Today's date (YYYY-MM-DD) in the story time zone, independent of the machine's own zone. */
export function storyToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: STORY_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

/** The moment the given story day ends: midnight at the end of that date in the story time zone. */
export function storyDayEnd(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00${STORY_UTC_OFFSET}`) + 24 * 60 * 60 * 1000).toISOString()
}

// ───────────────────────── state ─────────────────────────

export interface StoryState {
  date: string
  publishedAt: string
}

export type StoryStates = Partial<Record<StoryScope, StoryState>>

function isStoryState(value: unknown): value is Record<string, unknown> & { date: string } {
  if (!value || typeof value !== 'object') return false
  const state = value as Record<string, unknown>
  return typeof state.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(state.date)
}

async function readJsonIfPresent(file: string): Promise<unknown | null> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as unknown
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw new Error(`Could not read story state ${file}: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    })
  }
}

function normalizeStoryState(value: unknown): StoryState | null {
  if (!isStoryState(value)) return null
  return { date: value.date, publishedAt: typeof value.publishedAt === 'string' ? value.publishedAt : '' }
}

function parseStoryStates(value: unknown): StoryStates {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const record = value as Record<string, unknown>
  if (isStoryState(record)) return { home: normalizeStoryState(record) ?? undefined }

  const states: StoryStates = {}
  for (const scope of STORY_SCOPES) {
    const state = normalizeStoryState(record[scope])
    if (state) states[scope] = state
  }
  return states
}

/** Reads the unified state, migrating the previous flat and per-collection state files once. */
export async function readStoryStates(
  file = storyStateFile,
  legacyFiles = storyLegacyStateFiles,
): Promise<StoryStates> {
  const raw = await readJsonIfPresent(file)
  const current = parseStoryStates(raw)
  let migrated = raw !== null && isStoryState(raw)
  for (const scope of ['media', 'books'] as const) {
    const legacy = await readJsonIfPresent(legacyFiles[scope])
    if (legacy !== null) {
      const state = normalizeStoryState(legacy)
      if (state && !current[scope]) current[scope] = state
      await rm(legacyFiles[scope], { force: true })
      migrated = true
    }
  }
  if (migrated) await writeStoryStates(current, file)
  return current
}

export async function writeStoryStates(states: StoryStates, file = storyStateFile): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true })
  const normalized = Object.fromEntries(
    STORY_SCOPES.flatMap((scope) => {
      const state = normalizeStoryState(states[scope])
      return state ? [[scope, state]] : []
    }),
  )
  await writeFile(file, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8')
}

// ───────────────────────── folder ─────────────────────────

const naturalCompare = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare

export interface StoryMarkdownFile {
  name: string
  data: Record<string, unknown>
  body: string
}

export interface StoryFolder {
  /** Every .md file at the top of /story. */
  markdown: StoryMarkdownFile[]
  /** Every picture file at the top of /story (some may be used inside .md files). */
  images: string[]
  /** Every file under /story (posix paths relative to it): the pool the .md files can point to. */
  files: Set<string>
}

async function walkFiles(directory: string, prefix = ''): Promise<string[]> {
  const found: string[] = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) found.push(...(await walkFiles(path.join(directory, entry.name), relative)))
    else if (entry.isFile()) found.push(relative)
  }
  return found
}

export async function readStoryFolder(directory = storyRoot): Promise<StoryFolder> {
  let all: string[]
  try {
    all = (await walkFiles(directory)).sort(naturalCompare)
  } catch {
    return { markdown: [], images: [], files: new Set() }
  }
  const top = all.filter((name) => !name.includes('/'))
  const markdown: StoryMarkdownFile[] = []
  for (const name of top.filter((file) => path.extname(file).toLowerCase() === '.md')) {
    const source = (await readFile(path.join(directory, name), 'utf8')).replace(/^\uFEFF/, '')
    try {
      const parsed = matter(source)
      markdown.push({ name, data: parsed.data as Record<string, unknown>, body: parsed.content.trim() })
    } catch (error) {
      throw new Error(
        `story/${name}: invalid frontmatter (${error instanceof Error ? error.message.split('\n')[0] : String(error)})`,
        { cause: error },
      )
    }
  }
  return {
    markdown,
    images: top.filter((file) => imageExtensions.has(path.extname(file).toLowerCase())),
    files: new Set(all),
  }
}

export function storyFolderHasContent(folder: StoryFolder): boolean {
  return folder.markdown.length > 0 || folder.images.length > 0
}

/** Deletes everything inside a story scope (keeping the folder itself, with a .gitkeep so Git keeps it). */
export async function emptyStoryFolder(directory = storyRoot): Promise<number> {
  let removed = 0
  try {
    for (const name of await readdir(directory)) {
      if (name === '.gitkeep') continue
      await rm(path.join(directory, name), { recursive: true, force: true })
      removed += 1
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  await mkdir(directory, { recursive: true })
  await writeFile(path.join(directory, '.gitkeep'), '', 'utf8')
  return removed
}

/** Removes every expired scope, or one named scope when forced. Draft folders without a state are left alone. */
export async function cleanExpiredStories(
  forceScopes: StoryScope[] = [],
  stateFile = storyStateFile,
  directories: Record<StoryScope, string> = storyDirectories,
): Promise<StoryScope[]> {
  const states = await readStoryStates(stateFile)
  const today = storyToday()
  const cleaned: StoryScope[] = []
  for (const scope of STORY_SCOPES) {
    const state = states[scope]
    const force = forceScopes.includes(scope)
    if (!force && (!state || state.date >= today)) continue
    const removed = await emptyStoryFolder(directories[scope])
    if (removed > 0 || state || force) {
      delete states[scope]
      cleaned.push(scope)
    }
  }
  if (cleaned.length > 0) await writeStoryStates(states, stateFile)
  return cleaned
}

// ───────────────────────── article sections ─────────────────────────

/** Comparison key for Persian / Arabic text: same letters, no ZWNJ, diacritics, punctuation or case differences. */
export function normalizeKey(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/\u200c/g, '')
    .replace(/\u200d/g, '')
    .replace(/\u0640/g, '')
    .replace(/\p{M}/gu, '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

export interface ArticleSection {
  level: number
  /** Heading text without markup. */
  heading: string
  /** The section as Markdown: its heading line, then everything up to the next heading of the same or a higher level. */
  markdown: string
}

/** Splits a Markdown body at its `##`…`####` headings (fenced code is skipped). */
export function parseSections(body: string, plainText: (markdown: string) => string): ArticleSection[] {
  const lines = body.split(/\r?\n/)
  const headings: { index: number; level: number; raw: string }[] = []
  let fence: string | null = null
  lines.forEach((line, index) => {
    const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/)
    if (fenceMatch) {
      const marker = fenceMatch[1][0]
      if (fence === null) fence = marker
      else if (fence === marker) fence = null
      return
    }
    if (fence !== null) return
    const heading = line.match(/^(#{2,4})[ \t]+(.+?)[ \t]*#*[ \t]*$/)
    if (heading) headings.push({ index, level: heading[1].length, raw: heading[2] })
  })

  return headings.map((heading, position) => {
    const end = headings.slice(position + 1).find((next) => next.level <= heading.level)?.index ?? lines.length
    return {
      level: heading.level,
      heading: plainText(heading.raw),
      markdown: lines.slice(heading.index, end).join('\n').trim(),
    }
  })
}

export interface ArticleSource {
  meta: ArticleMeta
  body: string
  show?: boolean
  /** Books: the pages (`pages/<number>.md`), with media addresses already pointing at the published files. */
  pages?: { number: number; title?: string; body: string }[]
}

/** Finds an article by its folder name or title (exact first, then a unique partial match). */
function findArticle(articles: ArticleSource[], query: string): ArticleSource | null {
  const key = normalizeKey(query)
  if (!key) return null
  const exactPath = articles.filter(({ meta }) => {
    const fullPath = meta.category ? `${meta.category}/${meta.slug}` : meta.slug
    return normalizeKey(meta.slug) === key || normalizeKey(fullPath) === key
  })
  if (exactPath.length === 1) return exactPath[0]
  if (exactPath.length > 1) return null
  const exactTitle = articles.filter(({ meta }) => normalizeKey(meta.title) === key)
  if (exactTitle.length === 1) return exactTitle[0]
  if (exactTitle.length > 1) return null
  const partial = articles.filter(({ meta }) => normalizeKey(meta.title).includes(key))
  return partial.length === 1 ? partial[0] : null
}

function findSection(sections: ArticleSection[], query: string): ArticleSection | null {
  const key = normalizeKey(query)
  if (!key) return null
  const exact = sections.filter((section) => normalizeKey(section.heading) === key)
  if (exact.length > 0) return exact[0]
  const partial = sections.filter((section) => normalizeKey(section.heading).includes(key))
  return partial.length === 1 ? partial[0] : null
}

/**
 * `article title / section heading` → that section. Every `/` is tried as the separator, so titles and headings
 * that contain a slash still work. Returns null when no article matches (not an article link at all); throws when
 * the article exists but the section does not, listing the headings you can use.
 */
export function resolveSectionLink(
  reference: string,
  articles: ArticleSource[],
  plainText: (markdown: string) => string,
  where: string,
): { article: ArticleSource; section: ArticleSection } | null {
  for (let index = reference.indexOf('/'); index !== -1; index = reference.indexOf('/', index + 1)) {
    const article = findArticle(articles, reference.slice(0, index))
    if (!article) continue
    const sections = parseSections(article.body, plainText)
    const section = findSection(sections, reference.slice(index + 1))
    if (section) return { article, section }
    const available = sections.map((item) => `  - ${item.heading}`).join('\n') || '  (the article has no ## sections)'
    throw new Error(
      `${where}: article "${article.meta.title}" has no section "${reference.slice(index + 1).trim()}". Sections you can use:\n${available}`,
    )
  }
  return null
}

// ───────────────────────── fallback: a section of a random article ─────────────────────────

/** Small deterministic random generator: the same date always picks the same article and section. */
function seededRandom(seed: string): () => number {
  let hash = 1779033703 ^ seed.length
  for (let index = 0; index < seed.length; index += 1) {
    hash = Math.imul(hash ^ seed.charCodeAt(index), 3432918353)
    hash = (hash << 13) | (hash >>> 19)
  }
  let state = hash >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Any article that is on the site may be the story of the day, finished or not (a story only quotes one section, and
 * the article itself says when it is not finished). Test folders, adult articles and hidden ones never are.
 */
function isEligibleArticle(article: ArticleSource): boolean {
  return !isTestFolder(article.meta.slug) && !article.meta.adult && article.show !== false
}

function eligibleSections(article: ArticleSource, plainText: (markdown: string) => string): ArticleSection[] {
  return parseSections(article.body, plainText).filter(
    (section) => section.level === 2 && section.markdown.length <= 4000 && plainText(section.markdown).length >= 140,
  )
}

function articleStory(
  date: string,
  scope: string,
  articles: ArticleSource[],
  plainText: (markdown: string) => string,
): StoryData | null {
  const random = seededRandom(`${date}:${scope}`)
  const order = articles
    .filter((article) => isEligibleArticle(article))
    .sort(
      (left, right) =>
        (left.meta.category ?? '').localeCompare(right.meta.category ?? '') ||
        left.meta.slug.localeCompare(right.meta.slug),
    )
  for (let index = order.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1))
    ;[order[index], order[swap]] = [order[swap], order[index]]
  }

  for (const article of order) {
    // Whole `##` sections that read well on their own: enough text, not so long that a story becomes a chapter.
    const sections = eligibleSections(article, plainText)
    if (sections.length === 0) continue
    const section = sections[Math.floor(random() * sections.length)]
    return {
      id: `${date}:article:${scope}:${article.meta.category ?? ''}:${article.meta.slug}`,
      source: 'article',
      date,
      expiresAt: storyDayEnd(date),
      slides: [sectionSlide(article, section, plainText)],
    }
  }
  return null
}

export interface AutoStoriesData {
  home: StoryData | null
  sections: Record<'media' | 'books', StoryData | null>
  branches: Record<string, StoryData>
}

/** Book pages that read well as a story on their own: enough text, not so long that a story becomes a chapter. */
function eligiblePages(article: ArticleSource, plainText: (markdown: string) => string) {
  return (article.pages ?? []).filter((page) => page.body.length <= 4000 && plainText(page.body).length >= 140)
}

/** One page of a random book (and, for a book without pages, one section of it), chosen by the date. */
function bookStory(
  date: string,
  route: string,
  articles: ArticleSource[],
  plainText: (markdown: string) => string,
): StoryData | null {
  const random = seededRandom(`${date}:books-pages`)
  const order = articles
    .filter((article) => isEligibleArticle(article))
    .sort((left, right) => left.meta.slug.localeCompare(right.meta.slug))
  for (let index = order.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1))
    ;[order[index], order[swap]] = [order[swap], order[index]]
  }

  for (const book of order) {
    const pages = eligiblePages(book, plainText)
    if (pages.length > 0) {
      const page = pages[Math.floor(random() * pages.length)]
      const base = `${route}/${book.meta.slug}`
      return {
        id: `${date}:book:${book.meta.slug}:${page.number}`,
        source: 'article',
        date,
        expiresAt: storyDayEnd(date),
        slides: [
          {
            kind: 'markdown',
            markdown: page.body,
            kicker: `${book.meta.title} — صفحه ${page.number.toLocaleString('fa-IR')}`,
            link: { href: `${base}/${page.number}`, label: 'خواندن صفحه' },
            textLength: plainText(page.body).length,
          },
        ],
      }
    }
    const sections = (book.pages ?? []).length === 0 ? eligibleSections(book, plainText) : []
    if (sections.length > 0) {
      const section = sections[Math.floor(random() * sections.length)]
      return {
        id: `${date}:book:${book.meta.slug}:${section.heading}`,
        source: 'article',
        date,
        expiresAt: storyDayEnd(date),
        slides: [sectionSlide(book, section, plainText, route)],
      }
    }
  }
  return null
}

/**
 * Builds the deterministic story of the day:
 *  - the home page and everything under /media: one random section of a random article, picked from ALL the articles
 *    of the media section;
 *  - /books and everything under it: a random page of a random book.
 * There are no per-folder stories any more: a folder's page shows the same story as its section.
 */
export function buildAutoStories(
  date: string,
  collections: { scope: 'media' | 'books'; route: string; articles: ArticleSource[] }[],
  plainText: (markdown: string) => string,
): AutoStoriesData {
  const sections: Record<'media' | 'books', StoryData | null> = { media: null, books: null }

  for (const { scope, route, articles } of collections) {
    sections[scope] =
      scope === 'books' ? bookStory(date, route, articles, plainText) : articleStory(date, scope, articles, plainText)
  }

  return { home: sections.media ?? sections.books, sections, branches: {} }
}

function sectionSlide(
  article: ArticleSource,
  section: ArticleSection,
  plainText: (markdown: string) => string,
  articleRoute?: string,
): StorySlide {
  const route = `/${article.meta.category ?? articleRoute?.replace(/^\/+|\/+$/g, '') ?? 'media'}`
  return {
    kind: 'markdown',
    markdown: section.markdown,
    kicker: article.meta.title,
    link: { href: `${route}/${article.meta.slug}?find=${encodeURIComponent(section.heading)}`, label: 'خواندن مقاله' },
    textLength: plainText(section.markdown).length,
  }
}

// ───────────────────────── the owner's story folder ─────────────────────────

const knownKeys = new Set(['show', 'blog', 'seconds'])
const SINGLE_IMAGE = /^!\[[^\]]*\]\(\s*<?([^)\s>]+)>?\s*\)$/

/** Points relative media URLs (`./photo.jpg`) at the published copy and records which story files are used. */
function rewriteStoryMedia(
  markdown: string,
  files: Set<string>,
  baseUrl: string,
  used: Set<string>,
  mediaDirectory: string,
): string {
  const rewrite = (url: string): string => {
    if (isAbsoluteUrl(url)) return url
    const suffixAt = url.search(/[?#]/)
    const pathPart = suffixAt === -1 ? url : url.slice(0, suffixAt)
    const suffix = suffixAt === -1 ? '' : url.slice(suffixAt)
    const normalized = normalizeMediaPath(pathPart)
    if (!files.has(normalized)) return url
    used.add(normalized)
    return `${baseUrl}${mediaDirectory}/${encodeMediaPath(normalized)}${suffix}`
  }
  return markdown
    .replace(/(!?\[[^\]]*\]\(\s*<?)([^)\s>]+)/g, (_match, before: string, url: string) => `${before}${rewrite(url)}`)
    .replace(
      /\b(src|poster)(\s*=\s*)(["'])([^"']+)\3/g,
      (_match, key: string, equals: string, quote: string, url: string) =>
        `${key}${equals}${quote}${rewrite(url)}${quote}`,
    )
}

async function publishStoryMedia(
  files: Iterable<string>,
  sourceRoot = storyRoot,
  destinationRoot = storyMediaRoot,
): Promise<void> {
  for (const relative of files) {
    const source = path.join(sourceRoot, ...relative.split('/'))
    const destination = path.join(destinationRoot, ...relative.split('/'))
    await mkdir(path.dirname(destination), { recursive: true })
    if (/\.(mp4|m4v|mov)$/i.test(relative)) {
      const prepared = await prepareVideoForBrowser(source, mediaCacheRoot)
      await copyFile(prepared.filePath, destination)
      if (prepared.message) console.warn(`[story] ${relative}: ${prepared.message}`)
    } else {
      await copyFile(source, destination)
    }
    const size = (await stat(destination)).size
    if (size > 2_500_000)
      console.warn(`[story] ${relative}: ${(size / 1_000_000).toFixed(1)} MB: compress it, phones download every file.`)
  }
}

interface FolderStories {
  slides: StorySlide[]
  hidden: boolean
}

async function slidesFromFolder(folder: StoryFolder, options: BuildStoryOptions): Promise<FolderStories> {
  const used = new Set<string>()
  const entries: { name: string; slide: StorySlide | null }[] = []

  for (const file of folder.markdown) {
    const where = `story/${file.name}`
    const unknown = Object.keys(file.data).filter((key) => !knownKeys.has(key))
    if (unknown.length > 0)
      console.warn(`[story] ${where}: ignored frontmatter key(s) ${unknown.join(', ')} (known: show, blog, seconds)`)
    if (file.data.show === false) {
      entries.push({ name: file.name, slide: null })
      continue
    }

    const seconds = typeof file.data.seconds === 'number' && file.data.seconds > 0 ? file.data.seconds : undefined
    try {
      // 1. a link to a section of a blog article (frontmatter `blog:` or the file's whole text on one line)
      const reference =
        typeof file.data.blog === 'string'
          ? file.data.blog
          : file.body && !file.body.includes('\n') && file.body.includes('/')
            ? file.body
            : null
      if (reference !== null) {
        const linked = resolveSectionLink(reference, options.articles, options.plainText, where)
        if (linked) {
          if (linked.article.meta.adult)
            throw new Error(
              `${where}: "${linked.article.meta.title}" is an 18+ article; its text cannot be shown in a story.`,
            )
          entries.push({
            name: file.name,
            slide: {
              ...sectionSlide(linked.article, linked.section, options.plainText, options.articleRoute),
              ...(seconds ? { seconds } : {}),
            },
          })
          continue
        }
        if (typeof file.data.blog === 'string')
          throw new Error(
            `${where}: no article matches "blog: ${file.data.blog}". Write the article's title or folder name, then / and the section heading.`,
          )
      }

      // 2. the file's own Markdown
      if (!file.body) throw new Error(`${where}: the story is empty.`)
      const markdown = rewriteStoryMedia(
        file.body,
        folder.files,
        options.baseUrl,
        used,
        options.mediaDirectory ?? 'story-media',
      )
      const single = markdown.match(SINGLE_IMAGE)
      if (single && single[1].startsWith(`${options.baseUrl}story-media/`)) {
        entries.push({
          name: file.name,
          slide: { kind: 'image', src: single[1], textLength: 0, ...(seconds ? { seconds } : {}) },
        })
      } else {
        entries.push({
          name: file.name,
          slide: {
            kind: 'markdown',
            markdown,
            textLength: options.plainText(markdown).length,
            ...(seconds ? { seconds } : {}),
          },
        })
      }
    } catch (error) {
      // Development and publishing stop here so the mistake is fixed; the daily production build only skips it.
      if (!options.isProduction) throw error
      console.warn(`[story] skipped: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  // Pictures no .md file uses are stories of their own.
  for (const image of folder.images) {
    if (used.has(image)) continue
    used.add(image)
    entries.push({
      name: image,
      slide: {
        kind: 'image',
        src: `${options.baseUrl}${options.mediaDirectory ?? 'story-media'}/${encodeMediaPath(image)}`,
        textLength: 0,
      },
    })
  }

  const unusedOther = [...folder.files].filter(
    (name) => !used.has(name) && !name.includes('/') && path.extname(name).toLowerCase() !== '.md',
  )
  if (unusedOther.length > 0)
    console.warn(`[story] not used by any story (only pictures and .md files make stories): ${unusedOther.join(', ')}`)

  entries.sort((left, right) => naturalCompare(left.name, right.name))
  await publishStoryMedia(
    used,
    options.storyDir ?? storyRoot,
    path.join(projectRoot, 'public', options.mediaDirectory ?? 'story-media'),
  )
  const slides = entries.flatMap((entry) => (entry.slide ? [entry.slide] : []))
  const hidden = entries.length > 0 && entries.every((entry) => entry.slide === null) && folder.images.length === 0
  return { slides, hidden }
}

// ───────────────────────── build step ─────────────────────────

export interface BuildStoryOptions {
  scope: StoryScope
  date?: string
  isProduction: boolean
  /** Site base, e.g. `/Weblogs/`. */
  baseUrl: string
  articles: ArticleSource[]
  plainText: (markdown: string) => string
  state?: StoryState
  storyDir?: string
  mediaDirectory?: string
  articleRoute?: string
}

/** Builds one scope's manual story and copies its media; automatic stories are assembled separately. */
export async function buildStory(options: BuildStoryOptions): Promise<StoryData | null> {
  const today = options.date ?? storyToday()
  const storyDir = options.storyDir ?? storyRoot
  const mediaDirectory = options.mediaDirectory ?? `story-media/${options.scope}`
  const mediaRoot = path.join(projectRoot, 'public', mediaDirectory)
  const folder = await readStoryFolder(storyDir)
  await rm(mediaRoot, { recursive: true, force: true })

  const state = options.state
  const publishedToday = state?.date === today
  // Production shows the owner's story only when it was published today. Development also previews a draft.
  const useFolder = storyFolderHasContent(folder) && (publishedToday || (!options.isProduction && state == null))
  if (!useFolder) return null

  const { slides, hidden } = await slidesFromFolder(folder, {
    ...options,
    mediaDirectory,
  })
  const story: StoryData = {
    id: `${today}:custom:${options.scope}:${state?.publishedAt || 'draft'}`,
    source: 'custom',
    date: today,
    expiresAt: storyDayEnd(today),
    ...(publishedToday ? {} : { preview: true }),
    ...(hidden ? { hidden: true } : {}),
    slides,
  }
  if (hidden) console.log(`Story: hidden for ${options.scope} today (every story file has \`show: false\`).`)
  else if (slides.length === 0) return null
  else {
    console.log(
      `Story (${options.scope}): custom · ${slides.length} stor${slides.length === 1 ? 'y' : 'ies'}${story.preview ? ' (draft preview)' : ''}`,
    )
  }
  return story
}
