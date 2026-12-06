import { normalizeSearchText } from './normalize.ts'

/**
 * Small inline syntaxes written in Markdown text (never inside code):
 *
 *   ((متن))(سایز: کوچک، قرارگیری: وسط)   → small raised/lowered text, like ³¹²⁴ in Telegram
 *   😂 or {😂}                           → a sticker registered in src/emojis/emojis.ts (the key is the emoji itself)
 *
 * This file only finds them; markdown.ts turns them into nodes and plainText.ts into search text.
 */

export type MiniSize = 'small' | 'medium' | 'large'
export type MiniPlacement = 'top' | 'middle' | 'bottom'

export interface MiniOptions {
  size: MiniSize
  placement: MiniPlacement
}

export const DEFAULT_MINI: MiniOptions = { size: 'medium', placement: 'top' }

const sizeWords: Record<string, MiniSize> = { کوچک: 'small', متوسط: 'medium', بزرگ: 'large' }
const placementWords: Record<string, MiniPlacement> = { بالا: 'top', وسط: 'middle', پایین: 'bottom' }

/** Words are compared without spaces / ZWNJ and with Arabic letter variants unified. */
const compact = (value: string) => normalizeSearchText(value).replace(/\s+/g, '')

/**
 * `سایز: کوچک،قرارگیری: وسط` → options. Either part may be missing or in any order;
 * unknown words fall back to the defaults (`medium`, `top`).
 */
export function parseMiniOptions(raw: string | undefined): MiniOptions {
  const options = { ...DEFAULT_MINI }
  if (!raw) return options
  for (const part of raw.split(/[،,؛;]/u)) {
    const separator = part.search(/[:：]/u)
    if (separator < 0) continue
    const key = compact(part.slice(0, separator))
    const value = compact(part.slice(separator + 1))
    if (key === 'سایز' && value in sizeWords) options.size = sizeWords[value]
    else if (key === 'قرارگیری' && value in placementWords) options.placement = placementWords[value]
  }
  return options
}

export type InlineSegment =
  | { type: 'text'; value: string }
  | ({ type: 'mini'; text: string } & MiniOptions)
  /** `literal` is the emoji character as written (a bare emoji in the text, not in braces). */
  | { type: 'emoji'; name: string; literal?: string }

/** One emoji as typed: the pictograph, skin tone / variation selectors, and joined (ZWJ) sequences. */
const EMOJI_CHARACTER = String.raw`\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]*(?:\u200D\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]*)*`

// ((text)) optionally followed by (سایز: …) / (قرارگیری: …); or {name}; or a bare emoji character
const INLINE_PATTERN = new RegExp(
  // eslint-disable-next-line no-misleading-character-class
  String.raw`\(\(([^()\n]+?)\)\)(?:\(\s*((?:سایز|قرار[\s\u200c]*گیری)\s*[:：][^()\n]*)\))?|\{([^{}\n]+)\}|(${EMOJI_CHARACTER})`,
  'gu',
)

/** An emoji key without the invisible «emoji style» selector, so ♥ and ♥️ are the same sticker. */
export const emojiKey = (value: string): string => value.trim().replace(/\uFE0F/g, '')

/**
 * Splits text into plain text, mini-text and emoji segments. A `{name}` or a bare emoji character that is not a
 * registered emoji (see `isEmoji`) stays ordinary text, so other uses of braces and emoji are never touched.
 */
export function splitInline(value: string, isEmoji: (name: string) => boolean): InlineSegment[] {
  const segments: InlineSegment[] = []
  let textStart = 0

  const flushText = (end: number) => {
    if (end > textStart) segments.push({ type: 'text', value: value.slice(textStart, end) })
  }

  for (const match of value.matchAll(INLINE_PATTERN)) {
    const start = match.index ?? 0
    if (match[3] !== undefined) {
      const name = emojiKey(match[3])
      if (!isEmoji(name)) continue
      flushText(start)
      segments.push({ type: 'emoji', name })
    } else if (match[4] !== undefined) {
      const name = emojiKey(match[4])
      if (!isEmoji(name)) continue
      flushText(start)
      segments.push({ type: 'emoji', name, literal: match[4] })
    } else {
      flushText(start)
      segments.push({ type: 'mini', text: match[1].trim(), ...parseMiniOptions(match[2]) })
    }
    textStart = start + match[0].length
  }
  flushText(value.length)
  return segments
}

/** Text a reader sees/searches: mini-text keeps its words, emoji disappear. */
export function inlineToPlainText(value: string, isEmoji: (name: string) => boolean): string {
  return splitInline(value.replace(/\{[^{}\n]+\}/g, ''), isEmoji)
    .map((segment) => (segment.type === 'text' ? segment.value : segment.type === 'mini' ? segment.text : ''))
    .join('')
}
