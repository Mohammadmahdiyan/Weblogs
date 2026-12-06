import { describe, expect, it } from 'vitest'
import {
  articleDirectory,
  articleExists,
  buildFrontmatter,
  buildMarkdown,
  childFolders,
  emptySettings,
  exportEntries,
  isValidSegment,
  normalizeSegment,
  parseMarkdownDocument,
  sanitizeSegmentWhileTyping,
  safeFileName,
  zipFileName,
} from '../src/lib/editorDoc.ts'

describe('folder names', () => {
  it('accepts a-z 0-9 - _ only', () => {
    expect(isValidSegment('my-article_2')).toBe(true)
    for (const bad of ['', 'My', 'a b', 'مقاله', 'a.b', 'a/b']) expect(isValidSegment(bad)).toBe(false)
  })

  it('turns what was typed into a valid name', () => {
    expect(normalizeSegment('  My New Folder! ')).toBe('my-new-folder')
    expect(normalizeSegment('a..b  c')).toBe('a-b-c')
    expect(normalizeSegment('مقاله')).toBe('')
    expect(normalizeSegment('--x--')).toBe('x')
  })

  it('sanitizes spaces and uppercase as the user types', () => {
    expect(sanitizeSegmentWhileTyping('My Article', 10)).toEqual({ value: 'my-article', caret: 10 })
  })

  it('drops Persian letters without moving the caret incorrectly', () => {
    expect(sanitizeSegmentWhileTyping('abفارسیcd', 6)).toEqual({ value: 'abcd', caret: 2 })
  })

  it('keeps the caret in the middle after filtering characters', () => {
    expect(sanitizeSegmentWhileTyping('my!article', 5)).toEqual({ value: 'myarticle', caret: 4 })
  })

  it('applies the same rules to pasted text', () => {
    expect(sanitizeSegmentWhileTyping('PASTE New 1!', 12)).toEqual({ value: 'paste-new-1', caret: 11 })
  })

  it('makes a safe file name and keeps it unique', () => {
    expect(safeFileName('My Photo (1).JPG')).toBe('My-Photo-1.jpg')
    expect(safeFileName('عکس.png')).toBe('file.png')
    expect(safeFileName('a.png', new Set(['a.png', 'a-2.png']))).toBe('a-3.png')
  })
})

describe('index.md', () => {
  it('parses an index.md back into editable settings and body', () => {
    const parsed = parseMarkdownDocument(
      ['---', 'tags: [فارسی, "a: b"]', 'suggestions:', '  - پرسش اول', '  - پرسش دوم', 'description: خلاصه', 'lang: en', 'dir: ltr', 'show: false', '---', '', '# عنوان مقاله', '', 'متن بدنه'].join('\n'),
    )
    expect(parsed.settings).toEqual({
      ...emptySettings(),
      title: 'عنوان مقاله',
      tags: ['فارسی', 'a: b'],
      suggestions: ['پرسش اول', 'پرسش دوم'],
      description: 'خلاصه',
      lang: 'en',
      dir: 'ltr',
      hidden: true,
    })
    expect(parsed.body).toBe('متن بدنه')
  })

  it('parses Windows line endings from local Markdown files', () => {
    expect(parseMarkdownDocument('---\r\ntags: [پرسش]\r\n---\r\n\r\n# عنوان\r\n\r\nبدنه')).toMatchObject({
      settings: { title: 'عنوان', tags: ['پرسش'] },
      body: 'بدنه',
    })
  })

  it('ignores legacy unknown language values when importing Markdown', () => {
    expect(parseMarkdownDocument('---\ntags: []\nlang: unknown\n---\n\n# Title\n').settings.lang).toBe('')
  })

  it('has tags always, the filled-in settings, then # title and the text', () => {
    const settings = { ...emptySettings(), title: ' ازدواج  پیامبر ', tags: ['دفاع از اسلام', 'a: b'], suggestions: ['عبارت اول', '12'] }
    expect(buildMarkdown(settings, '\nمتن\n')).toBe(
      ['---', 'tags: [دفاع از اسلام, "a: b"]', 'suggestions:', '  - عبارت اول', '  - "12"', '---', '', '# ازدواج پیامبر', '', 'متن', ''].join('\n'),
    )
  })

  it('writes only the optional keys that were filled', () => {
    expect(buildFrontmatter(emptySettings())).toBe('---\ntags: []\n---')
    const frontmatter = buildFrontmatter({
      ...emptySettings(),
      description: ' خلاصه   متن ',
      readingTime: '5',
      hidden: true,
      lang: 'en',
      dir: 'ltr',
      coverEmbed: 'https://youtu.be/x',
      cover: 'https://example.com/a.jpg',
    })
    expect(frontmatter).toBe(
      ['---', 'tags: []', 'description: "خلاصه متن"', 'readingTime: 5', 'show: false', 'lang: en', 'dir: ltr', 'coverEmbed: "https://youtu.be/x"', 'cover: "https://example.com/a.jpg"', '---'].join('\n'),
    )
  })
})

describe('the zip', () => {
  const input = { collection: 'media', path: ['lives-nour', 'new-folder'], folder: 'my-article', markdown: '# x', assets: [{ name: 'cover.jpg', data: new Uint8Array([1]) }] }

  it('is content/<collection>/<folders>/<article>/index.md with the assets next to it', () => {
    expect(articleDirectory(input)).toBe('content/media/lives-nour/new-folder/my-article')
    expect(exportEntries(input).map((entry) => entry.path)).toEqual([
      'content/media/lives-nour/new-folder/my-article/index.md',
      'content/media/lives-nour/new-folder/my-article/cover.jpg',
    ])
    expect(zipFileName('my-article')).toBe('my-article.zip')
  })
})

describe('existing folders', () => {
  const slugs = ['lives-nour/spider-house/one', 'lives-nour/spider-house/two', 'lives-nour/motaghiya/three', 'solo']

  it('lists the folders below a path, and not the articles themselves', () => {
    expect(childFolders(slugs, [])).toEqual(['lives-nour'])
    expect(childFolders(slugs, ['lives-nour'])).toEqual(['motaghiya', 'spider-house'])
    expect(childFolders(slugs, ['lives-nour', 'spider-house'])).toEqual([])
  })

  it('knows when an article of that name is already there', () => {
    expect(articleExists(slugs, ['lives-nour', 'spider-house'], 'one')).toBe(true)
    expect(articleExists(slugs, ['lives-nour', 'spider-house'], 'new')).toBe(false)
  })
})
