/**
 * «Let an AI summarize this page»: the list of assistants, the prompt each one gets, and the remembered choice.
 *
 * Some assistants accept a prompt in the address (`?q=`), some do not. The prompt is therefore ALWAYS copied to the
 * clipboard as well, so the reader can paste it where it did not arrive by itself.
 */

export type SummaryAiId = 'arena' | 'claude' | 'chatgpt' | 'grok' | 'gemini' | 'deepseek'

export interface SummaryAi {
  id: SummaryAiId
  name: string
  /** Where the chat opens. */
  url: string
  /** Query-string key that fills the chat box with the prompt; none when the assistant has no such thing. */
  promptParam?: string
}

/** The order the picker shows them in. */
export const summaryAis: readonly SummaryAi[] = [
  { id: 'arena', name: 'Arena AI', url: 'https://arena.ai/' },
  { id: 'claude', name: 'Claude', url: 'https://claude.ai/new', promptParam: 'q' },
  { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/', promptParam: 'q' },
  { id: 'grok', name: 'Grok', url: 'https://grok.com/', promptParam: 'q' },
  { id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com/app' },
  { id: 'deepseek', name: 'DeepSeek', url: 'https://chat.deepseek.com/' },
]

export const summaryAiById = (id: string | null | undefined): SummaryAi | undefined =>
  summaryAis.find((ai) => ai.id === id)

/** Longer addresses are refused by servers (HTTP 431), so a longer prompt goes by clipboard only. */
const MAX_ADDRESS_LENGTH = 7000

/** The address to open: the chat with the prompt in it when the assistant supports that, else the plain chat. */
export function summaryAiAddress(ai: SummaryAi, prompt: string): string {
  if (!ai.promptParam) return ai.url
  const address = `${ai.url}?${ai.promptParam}=${encodeURIComponent(prompt)}`
  return address.length <= MAX_ADDRESS_LENGTH ? address : ai.url
}

/** Does opening this assistant already put the prompt in its chat box? */
export const prefillsPrompt = (ai: SummaryAi, prompt: string): boolean => summaryAiAddress(ai, prompt) !== ai.url

export type SummaryKind = 'media' | 'books'

/**
 * The prompt (in English only; the assistant is told to answer in Persian) for one page. `url` is the page's own
 * address, with no query or fragment. Articles of the media section also get the rules for quotations, sources and
 * Arabic text.
 *
 * Why it is written this way: a prompt that is too strict about «if you cannot read it everything, refuse» makes
 * assistants refuse as soon as their page tool returns a long page cut short, so the prompt first asks them to load
 * the rest, and only then to give up; and it says plainly that the task is a faithful summary of what a text says
 * (not an endorsement), so that a sharp-edged text is summarized instead of declined.
 */
export function buildSummaryPrompt(url: string, kind: SummaryKind): string {
  const parts: string[] = [
    `Please summarize this web page for me:\n\n${url}`,

    [
      'How to read it: open the address with your web / browsing tool and read the whole page carefully, word by word, from the first line to the last. If the page comes back cut off, load the rest (the next part, or open it again) until you have all of it.',
    ].join('\n'),

    [
      'What to write: an accurate, detailed summary in Persian (Farsi).',
      '- Begin with the introduction (the text before the first "##" heading).',
      '- Then cover EVERY second-level section ("##") and EVERY third-level section ("###"), in the order they appear. Do not leave any of them out, and use the headings of the page as the headings of your summary.',
      '- Text under deeper headings ("####" and below) belongs to the section above it: cover it there.',
    ].join('\n'),

    [
      'Length: be concise. Condense the text, do not retell it. The summary of each section is short, usually two to four sentences, and the whole summary is far shorter than the page. No preamble, no closing remarks, no repeating a heading or a quotation twice, and nothing the page does not say.',
    ].join('\n'),

    [
      'Accuracy: this is a faithful summary of what the text says. You are only reporting its content, not endorsing, judging or correcting it.',
      '- Do not interpret, explain, comment on or add anything of your own: no opinions, no outside knowledge.',
      '- The summary must carry exactly the meaning of the full text: the same claims and arguments, nothing added, nothing dropped, nothing made weaker or stronger.',
    ].join('\n'),
  ]

  if (kind === 'media') {
    parts.push(
      [
        'This page quotes narrations and other texts, usually with their sources. The following MUST be in the summary (they are the only parts that may be long: keep them exact, and keep everything around them short):',
        '1. The source of a quotation (book, volume, page, number, chain of narrators, or whatever the page gives; about 90% of the quotations have one). When a quotation has a source, write the source exactly as the page does, right where you summarize that quotation, together with (a) a short Persian summary of its translation and (b) the exact Arabic text, copied unchanged from the page.',
        '2. If a quotation has no source but has an Arabic text, put the complete Arabic text in the summary, copied unchanged, together with a short Persian summary of its translation.',
        '3. If a quoted passage has no Arabic text, do not shorten its Persian text: put it in the summary in full.',
        'Never change, correct, re-type or paraphrase the Arabic. Copy it exactly as it is.',
      ].join('\n'),
    )
  }

  parts.push(
    [
      'If the summary is too long for one reply, stop after a complete section and tell me, in Persian, to ask you to continue; then carry on from the next section.',
    ].join('\n'),

    [
      'If you cannot read the page: when you have no way to open the address, or what you get back is empty, an error, or only a title and a short description without the text of the article, do NOT write a summary and do NOT write anything from your own knowledge or from guessing what the page might say. Instead answer briefly, in Persian and in your own words, with three things: that you are sorry, you could not open the link or could not read the page; that I should go back to the website and choose a different AI; and this address, so that I can go back to the same page:',
      '',
      url,
      '',
      'If you could read only part of the page, summarize only what you really read, and say in Persian which sections you could not read.',
    ].join('\n'),
  )

  return parts.join('\n\n')
}

// ───────────────────────────── the remembered choice

const STORAGE_KEY = 'summary-ai'

/** Only the two calls used: this file is also compiled by the Node-side TypeScript project, which has no DOM types. */
interface KeyValueStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

const store = (): KeyValueStore | undefined => (globalThis as unknown as { localStorage?: KeyValueStore }).localStorage

export function readSummaryAi(): SummaryAi | undefined {
  try {
    return summaryAiById(store()?.getItem(STORAGE_KEY))
  } catch {
    return undefined
  }
}

export function saveSummaryAi(id: SummaryAiId): void {
  try {
    store()?.setItem(STORAGE_KEY, id)
  } catch {
    // Private mode: the choice just is not remembered.
  }
}
