import { describe, expect, it } from 'vitest'
import { sourceRangeForRenderedText } from '../src/lib/editorDoc.ts'

describe('rendered selection source mapping', () => {
  it('maps bold rendered text to its inner Markdown source', () => {
    const markdown = 'سلام **دنیا**'
    const range = sourceRangeForRenderedText(markdown, 'دنیا')
    expect(range).not.toBeNull()
    expect(markdown.slice(...range!)).toBe('دنیا')
  })

  it('maps link labels while ignoring their URL syntax', () => {
    const markdown = 'این [پیوند](https://example.com) است'
    const range = sourceRangeForRenderedText(markdown, 'پیوند')
    expect(range).not.toBeNull()
    expect(markdown.slice(...range!)).toBe('پیوند')
  })

  it('maps quoted and headed text without their structural prefixes', () => {
    const markdown = '# عنوان\n> متن نقل‌قول'
    const range = sourceRangeForRenderedText(markdown, 'متن نقل‌قول')
    expect(range).not.toBeNull()
    expect(markdown.slice(...range!)).toBe('متن نقل‌قول')
  })

  it('returns null when rendered selection cannot be mapped', () => {
    expect(sourceRangeForRenderedText('سلام', 'متن دیگر')).toBeNull()
  })
})
