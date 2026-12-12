import { describe, expect, it } from 'vitest'
import { splitIntoBlocks } from '../src/lib/editorBlocks.ts'

function expectRoundTrip(markdown: string): string[] {
  const blocks = splitIntoBlocks(markdown)
  let rebuilt = ''
  blocks.forEach((block, index) => {
    expect(block.text).toBe(markdown.slice(block.start, block.end))
    expect(block.start).toBeLessThanOrEqual(block.end)
    if (index > 0) expect(block.start).toBeGreaterThanOrEqual(blocks[index - 1].end)
    rebuilt += block.text
    const nextStart = blocks[index + 1]?.start ?? markdown.length
    rebuilt += markdown.slice(block.end, nextStart)
  })
  expect(rebuilt).toBe(markdown)
  return blocks.map((block) => block.text.trim())
}

describe('splitIntoBlocks', () => {
  it('splits paragraphs and preserves their exact separators', () => {
    expect(expectRoundTrip('اول\n\nدوم\n\nسوم')).toEqual(['اول', 'دوم', 'سوم'])
  })

  it('keeps Enter line breaks in one active editable block', () => {
    expect(expectRoundTrip('# سلام علیکم  \nاین یک متن تستیه')).toEqual(['# سلام علیکم  \nاین یک متن تستیه'])
  })

  it('round-trips empty, whitespace-only, and trailing-newline input', () => {
    expectRoundTrip('')
    expectRoundTrip(' \n\n')
    expectRoundTrip('متن\n\n')
  })

  it('keeps trailing blank-line separators outside the final editable block', () => {
    const markdown = 'اول\n\nدوم\n\n'
    const blocks = splitIntoBlocks(markdown)
    expect(blocks.map((block) => block.text)).toEqual(['اول', 'دوم'])
    expect(markdown.slice(blocks.at(-1)?.end ?? 0)).toBe('\n\n')
    expectRoundTrip(markdown)
  })

  it.each(['```js\none\n\n two\n```\n\noutside', '~~~\none\n\n two\n~~~\n\nبیرون'])(
    'does not split inside fenced code: %s',
    (markdown) => {
      expect(expectRoundTrip(markdown)).toHaveLength(2)
    },
  )

  it('keeps nested directives together', () => {
    expect(
      expectRoundTrip(':::accordion\nمتن\n\n:::item\nپرسش\n\nپاسخ\n:::\n\nادامه\n:::\n\nبیرون'),
    ).toHaveLength(2)
  })

  it('keeps chat blocks and their blank lines together', () => {
    expect(expectRoundTrip('::chat\nالف(سلام)\n\nب(خوبی؟)\n::\n\nپایان')).toHaveLength(2)
  })

  it('keeps multi-line message parentheses inside an item together', () => {
    expect(expectRoundTrip(':::item\nس1: (پرسش\nبا ادامه)\n\nپاسخ\n:::\n\nپایان')).toHaveLength(2)
  })

  it('keeps multi-line quote markers together', () => {
    expect(expectRoundTrip('پیش‌گفتار\n\n>> نقل‌قول\n\nادامه\n<<\n\nپس‌گفتار')).toHaveLength(3)
  })

  it('keeps a blank line before a list continuation in the same block', () => {
    expect(expectRoundTrip('متن فهرست:\n- یک\n\n  ادامهٔ یک\n- دو\n\nپاراگراف')).toHaveLength(2)
  })

  it('handles CRLF separators without normalizing them', () => {
    expect(expectRoundTrip('سلام\r\n\r\nدنیا\r\n\r\nپایان')).toEqual(['سلام', 'دنیا', 'پایان'])
  })
})
