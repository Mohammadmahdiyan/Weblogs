import { describe, expect, it } from 'vitest'
import {
  articleDirectory,
  articleExists,
  buildEmojiRegistrySource,
  buildFrontmatter,
  buildMarkdown,
  childFolders,
  emptySettings,
  exportEntries,
  escapePlainTextForMarkdown,
  isValidSegment,
  normalizeSegment,
  nextPageNumber,
  parseMarkdownDocument,
  parseMarkdownFile,
  reversePublishedMediaUrls,
  renumberPagesAfterDelete,
  reorderPage,
  sanitizeSegmentWhileTyping,
  safeFileName,
  zipFileName,
} from '../src/lib/editorDoc.ts'

describe('plain text paste', () => {
  it('keeps Markdown syntax as literal text after paste', () => {
    const pasted = '**bold** # heading [link](url)'
    const escaped = escapePlainTextForMarkdown(pasted)
    expect(escaped).toBe('\\*\\*bold\\*\\* \\# heading \\[link\\]\\(url\\)')
  })

  it('preserves numbered list markers when pasting numbered questions', () => {
    const pasted = '1. حاصل ۴² چقدر است؟\n\n2. حاصل ۲³ چقدر است؟'
    expect(escapePlainTextForMarkdown(pasted)).toBe('1. حاصل ۴² چقدر است؟\n\n2. حاصل ۲³ چقدر است؟')
    expect(escapePlainTextForMarkdown('۱) سوال اول')).toBe('۱) سوال اول')
  })
})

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

describe('local Markdown files', () => {
  it('round-trips our Markdown output, including fields and unknown frontmatter', () => {
    const settings = {
      ...emptySettings(),
      title: 'عنوان آزمایشی',
      tags: ['الف', 'a: b'],
      suggestions: ['پرسش: اول', 'دوم'],
      description: 'خلاصه',
      readingTime: '5',
      lang: 'ar' as const,
      dir: 'rtl' as const,
      cover: 'cover.jpg',
    }
    const original = buildMarkdown(settings, 'بدنه\n', undefined, ['sources:\n  - name: test\n    url: https://example.com/a:b'])
    const parsed = parseMarkdownFile(original)
    const roundTrip = buildMarkdown(parsed.settings, parsed.body, parsed.pageCount, parsed.extraFrontmatter)
    expect(roundTrip).toBe(original)
  })

  it('handles BOM, CRLF, no frontmatter and no title', () => {
    expect(parseMarkdownFile('\uFEFF---\r\nunknown: true\r\nnumber: 12\r\n---\r\n\r\nبدنه')).toMatchObject({
      settings: { title: '' },
      body: 'بدنه',
      extraFrontmatter: ['unknown: true', 'number: 12'],
    })
    expect(parseMarkdownFile('\uFEFFبدنه بدون عنوان').body).toBe('بدنه بدون عنوان')
  })

  it('parses quoted values and preserves unknown quoted colon values', () => {
    const parsed = parseMarkdownFile(['---', 'description: "خلاصه: کامل"', 'unknown: \'a: b\'', 'tags: [فارسی, "a: b"]', '---', '', '# عنوان', '', 'متن'].join('\n'))
    expect(parsed.settings.description).toBe('خلاصه: کامل')
    expect(parsed.settings.tags).toEqual(['فارسی', 'a: b'])
    expect(parsed.extraFrontmatter).toEqual(["unknown: 'a: b'"])
  })

  it('best-effort reverses published media URLs to relative addresses', () => {
    expect(reversePublishedMediaUrls('![]( /Weblogs/media/test/a.jpg )', 'media', 'test')).toContain('./a.jpg')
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
    expect(buildFrontmatter(emptySettings(), 3)).toBe('---\ntags: []\npageCount: 3\n---')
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

  it('exports contiguous book pages and page media under pages/', () => {
    const entries = exportEntries({
      collection: 'books',
      path: ['library'],
      folder: 'my-book',
      markdown: '# My book',
      assets: [{ name: 'cover.jpg', data: new Uint8Array([1]) }],
      pages: ['صفحهٔ اول', 'صفحهٔ دوم'],
      pageAssets: [{ name: 'figure.png', data: new Uint8Array([2]) }],
    })
    expect(entries.map((entry) => entry.path)).toEqual([
      'content/books/library/my-book/index.md',
      'content/books/library/my-book/cover.jpg',
      'content/books/library/my-book/pages/1.md',
      'content/books/library/my-book/pages/2.md',
      'content/books/library/my-book/pages/figure.png',
    ])
  })

  it('exports a custom-numbered page with title frontmatter', () => {
    const entries = exportEntries({
      collection: 'books',
      path: [],
      folder: 'my-book',
      markdown: '# My book',
      assets: [],
      pages: [{ number: 37, label: 'فصل آخر', body: 'متن صفحه' }],
    })
    const page = entries.find((entry) => entry.path.endsWith('/pages/37.md'))
    expect(page).toBeDefined()
    expect(new TextDecoder().decode(page?.data)).toBe('---\ntitle: "فصل آخر"\n---\n\nمتن صفحه\n')
  })
})

describe('emoji registry source', () => {
  it('exports sticker files and the regenerated registry into the zip entries', () => {
    const source = buildEmojiRegistrySource({ '😂': 'funnyface.svg' }, [{ key: 'ali-smile', file: 'ali-smile.webp' }])
    const entries = exportEntries({
      collection: 'media',
      path: [],
      folder: 'article',
      markdown: '# article',
      assets: [],
      emojiAssets: [{ name: 'ali-smile.webp', data: new Uint8Array([1, 2, 3]) }],
      emojiRegistrySource: source,
    })
    expect(entries.map((entry) => entry.path)).toEqual([
      'content/media/article/index.md',
      'src/emojis/ali-smile.webp',
      'src/emojis/emojis.ts',
    ])
  })

  it('keeps existing entries, adds entries in stable order, and escapes quotes', () => {
    const source = buildEmojiRegistrySource(
      { '😂': 'funnyface.svg', "ali's": 'ali.svg' },
      [{ key: 'ali-smile', file: 'ali-smile.png' }, { key: "quote's", file: "it's.png" }],
    )
    expect(source).toContain("'😂': 'funnyface.svg'")
    expect(source).toContain("'ali\\'s': 'ali.svg'")
    expect(source).toContain("'ali-smile': 'ali-smile.png'")
    expect(source).toContain("'quote\\'s': 'it\\'s.png'")
    expect(source.indexOf("'😂'")).toBeLessThan(source.indexOf("'ali-smile'"))
  })

  it('overwrites an existing key only for the matching added key', () => {
    const source = buildEmojiRegistrySource({ '😂': 'old.svg' }, [{ key: '😂', file: 'new.webp' }])
    expect(source.match(/'😂':/g)).toHaveLength(1)
    expect(source).toContain("'😂': 'new.webp'")
  })
})

describe('book pages', () => {
  it('calculates the next number for empty, sequential, labeled, and gapped pages', () => {
    expect(nextPageNumber([])).toBe(1)
    expect(nextPageNumber([{ number: 1, body: 'الف' }, { number: 2, body: 'ب' }])).toBe(3)
    expect(nextPageNumber([{ number: 1, body: 'الف' }, { number: 2, label: 'فصل دوم', body: 'ب' }])).toBe(3)
    expect(nextPageNumber([{ number: 1, body: 'الف' }, { number: 5, body: 'پنج' }])).toBe(6)
  })

  it('uses the highest used number as a duplicate guard for nextPageNumber', () => {
    expect(nextPageNumber([{ number: 1, body: 'الف' }, { number: 3, body: 'ب' }, { number: 3, body: 'تکراری' }])).toBe(4)
  })

  it('renumbers pages after delete and keeps every remaining body', () => {
    expect(renumberPagesAfterDelete(['یک', 'دو', 'سه'], 1)).toEqual(['یک', 'سه'])
  })

  it('moves a page and keeps an array of contiguous page bodies', () => {
    expect(reorderPage(['یک', 'دو', 'سه'], 0, 2)).toEqual(['دو', 'سه', 'یک'])
    expect(reorderPage(['یک', 'دو'], 0, 0)).toEqual(['یک', 'دو'])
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
