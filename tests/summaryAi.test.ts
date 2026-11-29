import { describe, expect, it } from 'vitest'
import {
  buildSummaryPrompt,
  prefillsPrompt,
  summaryAiAddress,
  summaryAiById,
  summaryAis,
} from '../src/lib/summaryAi.ts'

const url = 'https://example.github.io/Weblogs/media/lives-nour/spider-house/tohen-ba-ahle-beat'

describe('buildSummaryPrompt', () => {
  const prompt = buildSummaryPrompt(url, 'media')

  it('names the exact page twice: to read it, and to come back to', () => {
    expect(prompt.split(url)).toHaveLength(3)
  })

  it('asks for the introduction and every ## and ### section, read word by word', () => {
    expect(prompt).toContain('word by word')
    expect(prompt).toContain('introduction')
    expect(prompt).toContain('"##"')
    expect(prompt).toContain('"###"')
  })

  it('wants a faithful summary with no interpretation of its own', () => {
    expect(prompt).toContain('faithful summary')
    expect(prompt).toMatch(/Do not interpret/)
    expect(prompt).toMatch(/not endorsing/)
  })

  it('asks for the rest of a cut-off page before giving up, and gives up only without any text of the article', () => {
    expect(prompt).toMatch(/load the rest/)
    expect(prompt).toMatch(/If you cannot read the page/)
    expect(prompt).toMatch(/do NOT write anything from your own knowledge/)
    expect(prompt).toMatch(/only what you really read/)
  })

  it('tells the assistant to answer in Persian instead of containing any Persian itself', () => {
    expect(prompt).toContain('in Persian (Farsi)')
    expect(prompt).not.toMatch(/[\u0600-\u06FF]/)
  })

  it('asks for a short summary, and says only the required sources and Arabic may be long', () => {
    expect(prompt).toMatch(/Length: be concise/)
    expect(prompt).toMatch(/only parts that may be long/)
    expect(buildSummaryPrompt(url, 'books')).toMatch(/Length: be concise/)
  })

  it('lets a long answer continue in a second reply', () => {
    expect(prompt).toMatch(/too long for one reply/)
  })

  it('media articles get the source / Arabic rules', () => {
    expect(prompt).toContain('source')
    expect(prompt).toContain('Arabic')
    expect(prompt).toContain('in full')
  })

  it('books do not', () => {
    const book = buildSummaryPrompt(url, 'books')
    expect(book).not.toContain('Arabic')
    expect(book).toContain('"###"')
  })

  it('stays short enough to travel in an address', () => {
    expect(prompt.length).toBeLessThan(4200)
  })
})

describe('summaryAiAddress', () => {
  it('has the six assistants', () => {
    expect(summaryAis.map((ai) => ai.id)).toEqual(['arena', 'claude', 'chatgpt', 'grok', 'gemini', 'deepseek'])
  })

  it('puts the prompt in the address where the assistant takes it', () => {
    const chatgpt = summaryAiById('chatgpt')!
    expect(summaryAiAddress(chatgpt, 'a b')).toBe('https://chatgpt.com/?q=a%20b')
    expect(prefillsPrompt(chatgpt, 'a b')).toBe(true)
  })

  it('opens the plain chat where there is no such thing (the prompt is on the clipboard)', () => {
    const gemini = summaryAiById('gemini')!
    expect(summaryAiAddress(gemini, 'a b')).toBe(gemini.url)
    expect(prefillsPrompt(gemini, 'a b')).toBe(false)
  })

  it('does not build an address too long to be accepted', () => {
    const chatgpt = summaryAiById('chatgpt')!
    expect(summaryAiAddress(chatgpt, 'x'.repeat(8000))).toBe(chatgpt.url)
  })
})
