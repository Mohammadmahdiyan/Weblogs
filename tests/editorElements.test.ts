import { describe, expect, it } from 'vitest'
import { EDITOR_ELEMENTS, STICKERS, applyAction, attributes, buildLink, buildSpoiler, buildTooltip, elementById, quoteSelection, trimSelection, wordRangeAt, wrapSelection, type Values } from '../src/lib/editorElements.ts'

const build = (id: string, values: Values): string => {
  const element = elementById(id)
  if (!element || element.action.type !== 'dialog') throw new Error(`${id} is not a dialog element`)
  const filled: Values = {}
  for (const field of element.action.fields) filled[field.name] = values[field.name] ?? field.initial ?? ''
  return element.action.build(filled)
}

describe('attributes', () => {
  it('leaves out empty values and turns flags on', () => {
    expect(attributes({ a: 'x', b: '', c: undefined, d: true, e: false })).toBe('{a="x" d}')
    expect(attributes({ a: '', b: '' })).toBe('')
  })
  it('does not let a quote end the value', () => {
    expect(attributes({ title: 'say "hi"\n there' })).toBe(`{title="say 'hi' there"}`)
  })
})

describe('the buttons of the editor', () => {
  it('have unique ids and every group is used', () => {
    const ids = EDITOR_ELEMENTS.map((element) => element.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(EDITOR_ELEMENTS.map((element) => element.group)).size).toBe(7)
  })

  it('make the Markdown the site understands', () => {
    expect(build('small', { text: 'سلام', size: 'کوچک', placement: 'وسط' })).toBe('((سلام))(سایز: کوچک، قرارگیری: وسط)')
    expect(build('small', { text: 'سلام', size: 'متوسط', placement: 'بالا' })).toBe('((سلام))')
    expect(build('image', { src: './photo.jpg', alt: 'سند' })).toBe('![سند](./photo.jpg)')
    expect(build('video', { link: './clip.mp4', cover: './c.jpg', alt: 'فیلم' })).toBe('\n::video{link="./clip.mp4" cover="./c.jpg" alt="فیلم"}\n')
    expect(build('audio', { link: 'https://x/a.mp3' })).toBe('\n::audio{link="https://x/a.mp3"}\n')
    expect(build('gallery', { items: './a.jpg\n./b.mp4\n' })).toBe('\n:::gallery\n![](./a.jpg)\n![](./b.mp4)\n:::\n')
    expect(build('youtube', { url: 'https://youtu.be/x', start: '1m30s' })).toBe('\n::youtube{url="https://youtu.be/x" start="1m30s"}\n')
    expect(build('tooltip', { text: 'واژه', hint: 'معنی' })).toBe(':tooltip[واژه]{text="معنی"}')
    expect(build('honorific', { sign: 'ع' })).toBe('(ع)')
    expect(build('honorific', { sign: 'قدس سره' })).toBe('(قدس سره)')
    expect(build('spoiler', { text: 'راز متن' })).toBe('||راز متن||')
    expect(build('sticker', { emoji: '😂\n./custom.png' })).toBe('😂![استیکر](./custom.png)')
    expect(build('sticker', { emoji: '😂\n😂\n🙂' })).toBe('😂😂🙂')
    expect(build('accordion', { title: 'پرسش', text: 'پاسخ', open: 'true' })).toBe('\n:::accordion\n:::item{title="پرسش" open}\nپاسخ\n:::\n:::\n')
    expect(build('divider-text', { text: 'ادامه' })).toBe('\n--- ادامه ---\n')
  })

  it('link to a url, to an article of the site (with a heading), and to a minute of a video', () => {
    expect(build('link', { text: 'سایت', kind: 'url', url: 'https://example.com' })).toBe('[سایت](https://example.com)')
    expect(build('link', { text: 'مقاله', kind: 'article', article: '/media/a/b', heading: 'دلیل پاسخ' })).toBe('[مقاله](/media/a/b#دلیل-پاسخ)')
    expect(build('video-time', { text: 'دقیقه', time: '2:30', video: '1', article: '' })).toBe('[دقیقه](#t=2:30)')
    expect(build('video-time', { text: 'دقیقه', time: '90', video: '2', article: '/media/a/b' })).toBe('[دقیقه](/media/a/b#t=90&v=2)')
  })

  it('make a chat of lines, taking turns when a line has no side', () => {
    expect(build('chat', { a: 'علی', b: '', messages: 'سلام\nچطوری\nالف: خوبی\nخوبم' })).toBe('\n::chat{a="علی"}\na(سلام)\nb(چطوری)\na(خوبی)\nb(خوبم)\n::\n')
  })

  it('make a table', () => {
    expect(build('table', { columns: '2', rows: '1' })).toBe('\n| ستون 1 | ستون 2 |\n| --- | --- |\n|   |   |\n')
  })

  it('offer every sticker of the site', () => {
    expect(STICKERS).toContain('😂')
    expect(STICKERS.length).toBeGreaterThan(5)
  })
})

describe('wordRangeAt', () => {
  it('selects only the clicked word without adjacent whitespace or punctuation', () => {
    expect(wordRangeAt('سلام علیکم و رحمة', 7)).toEqual([5, 10])
  })
})

describe('trimSelection', () => {
  it('trims leading and trailing spaces and multiple whitespace characters', () => {
    const value = 'سلام  علیکم \t و رحمة'
    expect(trimSelection(value, 4, 13)).toEqual([6, 11])
  })

  it('trims newlines and non-breaking spaces', () => {
    const value = '\n\u00a0متن\u00a0\n'
    expect(trimSelection(value, 0, value.length)).toEqual([2, 5])
  })

  it('keeps ZWNJ inside a selected word', () => {
    const value = 'می\u200cروم '
    expect(trimSelection(value, 0, value.length)).toEqual([0, 6])
  })

  it('returns an empty selection for whitespace-only ranges', () => {
    expect(trimSelection('الف \t ب', 3, 5)).toEqual([5, 5])
  })
})

describe('applyAction', () => {
  const action = (id: string) => {
    const element = elementById(id)
    if (!element || element.action.type === 'dialog') throw new Error('no such simple action')
    return element.action
  }

  it('wraps the selection, or a placeholder that stays selected', () => {
    expect(applyAction(action('bold'), 'یک متن', 3, 6)).toEqual({ value: 'یک **متن**', start: 5, end: 8 })
    const empty = applyAction(action('bold'), '', 0, 0)
    expect(empty.value).toBe('**متن پررنگ**')
    expect(empty.value.slice(empty.start, empty.end)).toBe('متن پررنگ')
  })

  describe('selection formatting helpers', () => {
    it('wraps the trimmed selection and preserves surrounding whitespace', () => {
      expect(wrapSelection('سلام علیکم و رحمة', 4, 11, '**', '**').value).toBe('سلام **علیکم** و رحمة')
    })

    it('prefixes all selected lines as a quote while keeping unselected text', () => {
      expect(quoteSelection('پیش\nیک\nدو\nپس', 4, 9).value).toBe('پیش\n> یک\n> دو\nپس')
      expect(quoteSelection('سلام', 0, 0).value).toBe('سلام')
    })

    it('builds a link and tooltip using the site syntax', () => {
      expect(buildLink('متن انتخاب‌شده', 'https://example.com/a')).toBe('[متن انتخاب‌شده](https://example.com/a)')
      expect(buildLink('متن', '/media/article')).toBe('[متن](/media/article)')
      expect(buildTooltip('واژه', 'معنی "واژه"')).toBe(':tooltip[واژه]{text="معنی \'واژه\'"}')
    })

    it('builds spoilers for default, custom, and no animation text', () => {
      expect(buildSpoiler(' راز ', 'default')).toBe('||راز||')
      expect(buildSpoiler('راز', 'custom', 'اقرأ')).toBe('||راز||{متن انیمیشن:اقرأ}')
      expect(buildSpoiler('راز', 'none')).toBe('||راز||{متن انیمیشن:}')
    })
  })

  it('wraps only the non-whitespace selection and leaves spaces outside', () => {
    expect(applyAction(action('bold'), 'سلام علیکم و رحمة', 5, 11).value).toBe('سلام **علیکم** و رحمة')
    expect(applyAction(action('bold'), 'الف\n  متن \nب', 4, 9).value).toBe('الف\n  **متن** \nب')
  })

  it('puts a prefix in front of every line the selection touches (numbers count up)', () => {
    expect(applyAction(action('h2'), 'الف\nب', 5, 5).value).toBe('الف\n## ب')
    expect(applyAction(action('numbers'), 'الف\nب\nپ', 1, 6).value).toBe('1. الف\n2. ب\n3. پ')
    expect(applyAction(action('quote-long'), 'متن', 0, 0).value).toBe('>$ متن')
  })

  it('inserts a snippet where the cursor is', () => {
    expect(applyAction(action('divider'), 'الف', 3, 3).value).toBe('الف\n---\n')
  })
})
