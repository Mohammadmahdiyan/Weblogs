import { isTouchDevice } from './clipboard'
import type { TelegramOptions } from './telegram'

/**
 * How a copy for Telegram is made on this device. `pageUrl` is the article's own address (it makes links such as
 * `#section` work once pasted); `links: false` is a copy with no link in it (for groups that delete them).
 * Telegram on phones has no way to paste a quote, so there quotes are wrapped in « … » in both halves of the clipboard.
 */
export const telegramOptions = (pageUrl: string, links = true): TelegramOptions => ({
  plainQuote: isTouchDevice() ? 'guillemets' : 'marker',
  pageUrl,
  links,
})
