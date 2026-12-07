import { emojis } from '../emojis/emojis.ts'
import { emojiKey } from './inline.ts'

/** emoji (written bare or as `{emoji}`) → sticker file name inside src/emojis/. */
export const emojiFiles: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(emojis).map(([emoji, file]) => [emojiKey(emoji), file]),
)

const runtimeEmojiUrls = new Map<string, string>()

export function registerRuntimeEmoji(key: string, url: string): void {
  runtimeEmojiUrls.set(emojiKey(key), url)
}

export function unregisterRuntimeEmoji(key: string): void {
  runtimeEmojiUrls.delete(emojiKey(key))
}

export function runtimeEmojiUrl(key: string): string | undefined {
  return runtimeEmojiUrls.get(emojiKey(key))
}

export function isEmoji(name: string): boolean {
  const key = emojiKey(name)
  return runtimeEmojiUrls.has(key) || Object.prototype.hasOwnProperty.call(emojiFiles, key)
}

export function emojiFile(name: string): string | undefined {
  const key = emojiKey(name)
  if (runtimeEmojiUrls.has(key)) return key
  return isEmoji(name) ? emojiFiles[key] : undefined
}
