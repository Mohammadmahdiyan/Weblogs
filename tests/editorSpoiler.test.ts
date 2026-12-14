import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { buildSpoiler } from '../src/lib/editorElements.ts'
import { createMarkdownProcessor } from '../src/lib/markdown.ts'

describe('editor rich-text HTML output', () => {
  it('renders saved bold, italic, and strike formatting after the editor loses focus', async () => {
    const processor = createMarkdownProcessor({})
    const file = await processor.process('<strong>Bold</strong> <em>Italic</em> <del>Strike</del>')
    const html = renderToStaticMarkup(file.result as ReactElement)
    expect(html).toContain('<strong>Bold</strong>')
    expect(html).toContain('<em>Italic</em>')
    expect(html).toContain('<del>Strike</del>')
  })
})

describe('editor spoiler syntax', () => {
  it.each([
    ['default', '||راز||', 'false', ''],
    ['custom', '||راز||{متن انیمیشن:بخوان}', 'true', 'بخوان'],
    ['none', '||راز||{متن انیمیشن:}', 'true', ''],
  ] as const)('is understood by the site parser for %s animation', async (mode, source, hasDirective, animationText) => {
    expect(buildSpoiler('راز', mode, mode === 'custom' ? 'بخوان' : '')).toBe(source)
    const processor = createMarkdownProcessor({
      'mdx-spoiler': ({ children, hasAnimationDirective, animationText: text }) =>
        createElement(
          'span',
          { 'data-has-directive': String(hasAnimationDirective !== undefined && hasAnimationDirective !== false), 'data-animation-text': text ?? '' },
          children,
        ),
    })
    const file = await processor.process(source)
    const html = renderToStaticMarkup(file.result as ReactElement)
    expect(html).toContain(`data-has-directive="${hasDirective}"`)
    expect(html).toContain(`data-animation-text="${animationText}"`)
    expect(html).toContain('راز')
  })
})
