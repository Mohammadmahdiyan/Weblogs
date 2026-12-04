import { normalizeWithMap, type NormalizedText } from './normalize.ts'

/** Query-string key that tells an article page which text to scroll to and highlight. */
export const FIND_PARAM = 'find'

/** Query-string key with the 1-based occurrence to jump to when the text appears several times (omitted = first). */
export const FIND_INDEX_PARAM = 'n'

/** Query-string key with the END of a long passage: `find` is its beginning, this is where the highlight stops. */
export const FIND_END_PARAM = 'e'

/** Characters of context kept on EACH side of the match, so the match is always in the middle. */
export const SNIPPET_CONTEXT = 45

export interface ContentMatch {
  before: string
  match: string
  after: string
  /** Index of the match in the ORIGINAL content string. */
  start: number
}

/**
 * Link to an article; after a content search it also carries the text to jump to and, when the reader
 * stepped to a later occurrence with the arrows, which occurrence (0-based `occurrence`, written 1-based).
 */
export function articleHref(slug: string, contentTerm: string, occurrence: number, basePath: string): string {
  const term = contentTerm.trim()
  if (!term) return `${basePath}/${slug}`
  const index = occurrence > 0 ? `&${FIND_INDEX_PARAM}=${Math.floor(occurrence) + 1}` : ''
  return `${basePath}/${slug}?${FIND_PARAM}=${encodeURIComponent(term)}${index}`
}

/** Reads the 0-based occurrence out of the `n` query value (missing / invalid → 0). */
export function parseOccurrence(value: string | null): number {
  const number = Number.parseInt(value ?? '', 10)
  return Number.isFinite(number) && number > 1 ? number - 1 : 0
}

const cache = new Map<string, NormalizedText>()

function normalizedBody(content: string): NormalizedText {
  let value = cache.get(content)
  if (!value) {
    value = normalizeWithMap(content)
    // Bodies are few; the cap only protects against an unbounded index.
    if (cache.size > 200) cache.clear()
    cache.set(content, value)
  }
  return value
}

const squash = (value: string) => value.replace(/\s+/g, ' ')

function snippetAt(content: string, start: number, end: number, context: number): ContentMatch {
  const room = Math.min(context, start, content.length - end)
  const from = start - room
  const to = end + room
  return {
    before: `${room > 0 && from > 0 ? '…' : ''}${squash(content.slice(from, start))}`,
    match: squash(content.slice(start, end)),
    after: `${squash(content.slice(end, to))}${room > 0 && to < content.length ? '…' : ''}`,
    start,
  }
}

/**
 * Finds EVERY occurrence of `query` in `content` (ignoring ي/ی, ZWNJ, diacritics, digit forms…), in reading
 * order and without overlaps. Each one comes with a snippet that has the match in the exact middle: the same
 * number of characters before and after it (fewer when the match is close to the start or end of the text).
 */
export function findContentMatches(content: string, query: string, context = SNIPPET_CONTEXT): ContentMatch[] {
  const needle = normalizeWithMap(query).text
  if (!needle) return []
  const body = normalizedBody(content)
  const matches: ContentMatch[] = []

  for (let index = body.text.indexOf(needle); index >= 0; index = body.text.indexOf(needle, index + needle.length)) {
    const start = body.map[index]
    const end = body.map[index + needle.length - 1] + 1
    matches.push(snippetAt(content, start, end, context))
  }
  return matches
}

/** The first occurrence only (see `findContentMatches`). */
export function findContentMatch(content: string, query: string, context = SNIPPET_CONTEXT): ContentMatch | null {
  return findContentMatches(content, query, context)[0] ?? null
}

// ───────────────────────────── word by word

export interface WordMatch extends ContentMatch {
  /** The word (as the reader typed it) this snippet is centred on: the rarest one in the article. */
  word: string
  /** Which occurrence of `word` this is, in the article text (0-based; the title is not counted), for `articleHref`. */
  occurrence: number
  /** How many of the searched words are within `WORD_RADIUS` characters of this place (all of them = they are together). */
  together: number
}

export interface WordsResult {
  /** The words, each only once, as typed. */
  words: string[]
  /** Every place of the article where the rarest word is, the best (most words close by) first. */
  matches: WordMatch[]
  /** Higher is better: words close together first, then how often they occur. */
  score: number
}

/** Words that are this close (in characters of the normalized text) count as «together». */
export const WORD_RADIUS = 240

/** The words of a query: split at spaces (not at ZWNJ, which is inside Persian words), each only once. */
export function splitWords(query: string): string[] {
  const seen = new Set<string>()
  const words: string[] = []
  for (const word of query.split(/\s+/u)) {
    const key = normalizeWithMap(word).text
    if (key && !seen.has(key)) {
      seen.add(key)
      words.push(word)
    }
  }
  return words
}

function occurrencesIn(text: string, needle: string): number[] {
  const found: number[] = []
  for (let index = text.indexOf(needle); index >= 0; index = text.indexOf(needle, index + needle.length)) found.push(index)
  return found
}

/**
 * An article contains the words when EVERY word is somewhere in its text, in any order (ignoring ي/ی, ZWNJ, diacritics
 * and digit forms, like all searches here). Returns null when one of them is missing. Otherwise the places of the
 * rarest word, each with a snippet around it, ordered so that the places with the most of the other words close by come
 * first: that is where the reader most likely wants to be taken.
 */
export function findWordMatches(content: string, query: string, titleLength = 0, context = SNIPPET_CONTEXT): WordsResult | null {
  const words = splitWords(query)
  if (words.length === 0) return null
  const body = normalizedBody(content)
  const needles = words.map((word) => normalizeWithMap(word).text)
  const positions = needles.map((needle) => occurrencesIn(body.text, needle))
  if (positions.some((list) => list.length === 0)) return null

  const rarest = positions.reduce((best, list, index) => (list.length < positions[best].length ? index : best), 0)
  const inTitle = positions[rarest].filter((index) => body.map[index] < titleLength).length
  const matches = positions[rarest].map((index, order): WordMatch => {
    const together = positions.filter((list) => list.some((other) => Math.abs(other - index) <= WORD_RADIUS)).length
    const start = body.map[index]
    const end = body.map[index + needles[rarest].length - 1] + 1
    return { ...snippetAt(content, start, end, context), word: words[rarest], occurrence: Math.max(0, order - inTitle), together }
  })
  matches.sort((first, second) => second.together - first.together || first.start - second.start)

  const total = positions.reduce((sum, list) => sum + list.length, 0)
  return { words, matches, score: matches[0].together * 1000 + Math.min(total, 999) }
}

/**
 * Which occurrence INSIDE THE ARTICLE TEXT a search hit is. The search index starts with the article title,
 * which is not part of the rendered body, so hits that sit in the title do not count.
 */
export function bodyOccurrence(matches: readonly ContentMatch[], index: number, titleLength: number): number {
  const inTitle = matches.filter((match) => match.start < titleLength).length
  return Math.max(0, index - inTitle)
}
