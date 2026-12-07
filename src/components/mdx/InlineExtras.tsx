import type { ReactNode } from 'react'

/** Small raised/lowered text: `((متن))(سایز: کوچک، قرارگیری: وسط)`. See src/lib/inline.ts. */
export function Mini({ miniSize = 'medium', miniPlacement = 'top', children }: {
  miniSize?: string
  miniPlacement?: string
  children?: ReactNode
}) {
  return <span className="md-mini" data-size={miniSize} data-placement={miniPlacement}>{children}</span>
}

import { runtimeEmojiUrl } from '../../lib/emojiRegistry'

// Every supported sticker in src/emojis/ → its built URL. Names come from src/emojis/emojis.ts.
const emojiUrls = import.meta.glob('../../emojis/*.{svg,png,jpg,jpeg,webp,gif}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>

/** Inline sticker: a registered emoji or named key. */
export function Emoji({
  emojiName = '',
  emojiFile = '',
  emojiLiteral,
}: {
  emojiName?: string
  emojiFile?: string
  emojiLiteral?: string
}) {
  const url = runtimeEmojiUrl(emojiName) ?? emojiUrls[`../../emojis/${emojiFile}`]
  if (!url) return <>{emojiLiteral ?? `{${emojiName}}`}</>
  return <img src={url} alt={emojiName} title={emojiName} draggable={false} className="md-emoji" />
}
