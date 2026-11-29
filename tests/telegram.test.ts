import { describe, expect, it } from 'vitest'
import { prepareSource, telegramBlocks, telegramFromMarkdown, telegramPart } from '../src/lib/telegram.ts'

const offsetOf = (markdown: string, snippet: string) => prepareSource(markdown).indexOf(snippet)

describe('telegramFromMarkdown', () => {
  it('turns formatting into Telegram markup and into HTML', () => {
    const { text, html } = telegramFromMarkdown('متن **بولد** و *کج* و ~~خط‌خورده~~ و `mono` و ||راز|| و <u>زیرخط</u>')
    expect(text).toBe('متن **بولد** و __کج__ و ~~خط‌خورده~~ و `mono` و ||راز|| و زیرخط')
    expect(html).toBe(
      'متن <b>بولد</b> و <i>کج</i> و <s>خط‌خورده</s> و <code>mono</code> و <tg-spoiler>راز</tg-spoiler> و <u>زیرخط</u>',
    )
  })

  it('keeps quotes as quotes and links as links', () => {
    const { text, html } = telegramFromMarkdown('> نقل\n\n[سایت](https://example.com) و [مقاله](/blog/a)')
    expect(text).toContain('> نقل')
    expect(text).toContain('سایت (https://example.com)')
    expect(html).toContain('<blockquote>نقل</blockquote>')
    // Telegram drops the <a href> of pasted HTML, so the address is written out after the words.
    expect(html).toContain('سایت (<a href="https://example.com">https://example.com</a>)')
    expect(html).toMatch(/مقاله \(<a href="(https?:\/\/[^"]+\/blog\/a)">\1<\/a>\)/)
  })

  it('makes headings bold, lists with bullets, writes an image as «عکس» and drops relative links', () => {
    const { text } = telegramFromMarkdown('## عنوان\n\n- الف\n- ب\n\n![تصویر](./a.jpg) [محلی](#x)')
    expect(text).toBe('**عنوان**\n\n• الف\n• ب\n\nعکس محلی')
  })

  it('puts a quote with blank lines (>> … <<) in ONE quote', () => {
    expect(telegramFromMarkdown('>> الف\n\nب<<').text).toBe('> الف\n>\n> ب')
  })

  it('writes accordion titles and chat messages', () => {
    const { text } = telegramFromMarkdown(
      ':::accordion\n:::item{title="عنوان"}\nسوال1 : (این چیست؟)\nجواب1 : (پاسخ)\n:::\n:::',
    )
    expect(text).toBe('**عنوان**\n\n**سوال ۱:** این چیست؟\n\n**جواب ۱:** پاسخ')
  })

  it('makes quoted source text copyable in Telegram and keeps its source link clickable', () => {
    const { text, html } = telegramFromMarkdown(
      ':::source{site="کتاب" url="https://example.com/source"}\n\nمتن آماده کپی\n\n:::',
    )
    expect(text).toContain('`متن آماده کپی`')
    expect(text).toContain('مشاهده در منبع (https://example.com/source)')
    expect(html).toContain('<code>متن آماده کپی</code>')
    expect(html).toContain('مشاهده در منبع (<a href="https://example.com/source">https://example.com/source</a>)')
  })
})

describe('plainQuote for phones', () => {
  it('wraps a quote in « … » instead of starting each line with >, in the plain text and in the HTML', () => {
    const { text, html } = telegramFromMarkdown('پیش\n\n> نقل **مهم**\n\nپس', { plainQuote: 'guillemets' })
    expect(text).toBe('پیش\n\n«نقل **مهم**»\n\nپس')
    expect(html).toContain('«نقل <b>مهم</b>»')
    expect(html).not.toContain('<blockquote>')
  })

  it('keeps the real <blockquote> in the HTML by default (desktop)', () => {
    expect(telegramFromMarkdown('> نقل **مهم**').html).toContain('<blockquote>نقل <b>مهم</b></blockquote>')
  })

  it('keeps several paragraphs of one quote inside one pair of « »', () => {
    expect(telegramFromMarkdown('>> الف\n\nب<<', { plainQuote: 'guillemets' }).text).toBe('«الف\n\nب»')
  })

  it('does not change the default', () => {
    expect(telegramFromMarkdown('> نقل').text).toBe('> نقل')
  })
})

describe('telegramPart', () => {
  const markdown = '## یک\n\nمتن یک\n\n### زیر\n\nمتن زیر\n\n## دو\n\nمتن دو\n\n> نقل'

  it('copies a heading together with everything up to the next heading of the same level', () => {
    const part = telegramPart(markdown, offsetOf(markdown, '## یک'))
    expect(part?.kind).toBe('section')
    expect(part?.payload.text).toBe('**یک**\n\nمتن یک\n\n**زیر**\n\nمتن زیر')
  })

  it('copies a quote by itself, and nothing for an unknown offset', () => {
    expect(telegramPart(markdown, offsetOf(markdown, '> نقل'))).toMatchObject({
      kind: 'quote',
      payload: { text: '> نقل' },
    })
    expect(telegramPart(markdown, 9999)).toBeNull()
  })

  it('stops a ## section at the next ## but keeps its ### parts', () => {
    expect(telegramPart(markdown, offsetOf(markdown, '## دو'))?.payload.text).toBe('**دو**\n\nمتن دو\n\n> نقل')
    expect(telegramPart(markdown, offsetOf(markdown, '### زیر'))?.payload.text).toBe('**زیر**\n\nمتن زیر')
  })
})

describe('honorifics', () => {
  it('writes the phrase instead of the picture marker', () => {
    const { text } = telegramFromMarkdown(
      'موسی (ع) و رسول الله (ص) و رسول الله (صلى الله عليه وسلم) و الله (جل) و ابوبکر (رض) و پیامبر (علیه السلام)',
    )
    expect(text).toBe(
      'موسی (علیه السلام) و رسول الله (ﷺ) و رسول الله (ﷺ) و الله (جل جلاله) و ابوبکر (رضی الله عنه) و پیامبر (علیه السلام)',
    )
  })

  it('leaves other parentheses alone', () => {
    expect(telegramFromMarkdown('این (یک مثال) است').text).toBe('این (یک مثال) است')
  })
})

describe('enters and images', () => {
  it('keeps the Enters of the source', () => {
    expect(telegramFromMarkdown('خط اول\nخط دوم\n\nپاراگراف').text).toBe('خط اول\nخط دوم\n\nپاراگراف')
    expect(telegramFromMarkdown('خط اول\nخط دوم').html).toBe('خط اول<br>خط دوم')
    expect(telegramFromMarkdown('> نقل\nادامه').text).toBe('> نقل\n> ادامه')
  })

  it('writes a picture as «عکس» (never its file name) unless it has an alt text; a video or sound keeps its file name', () => {
    expect(telegramFromMarkdown('![](./17hazar-in-qadir-top-site.png)').text).toBe('عکس')
    expect(telegramFromMarkdown('![](./photos/my%20pic.png?v=2)').text).toBe('عکس')
    expect(telegramFromMarkdown('![](./a.mp4)').text).toBe('a.mp4')
    expect(telegramFromMarkdown('::video{link="./clip.mp4", cover="./c.jpg"}').text).toBe('clip.mp4')
  })

  it('names several pictures «عکس اول»، «عکس دوم»، «عکس سوم»', () => {
    const three = '![](a.png)\n![](b.png)\n![](c.png)'
    expect(telegramFromMarkdown(three).text).toBe('عکس اول\nعکس دوم\nعکس سوم')
    expect(telegramFromMarkdown('متن\n\n![](a.png)\n\nمتن دو\n\n![](b.png)').text).toBe(
      'متن\n\nعکس اول\n\nمتن دو\n\nعکس دوم',
    )
    expect(telegramFromMarkdown('![](a.png)\n\n::video{link="v.mp4"}').text).toBe('عکس\n\nv.mp4')
    const many = Array.from({ length: 21 }, (_, index) => `![](${index}.png)`).join('\n')
    expect(telegramFromMarkdown(many).text.split('\n').slice(-2)).toEqual([
      'عکس بیستم',
      `عکس ${(21).toLocaleString('fa-IR')}`,
    ])
  })

  it('writes the address of a picture after its label when it has one', () => {
    expect(telegramFromMarkdown('![](https://example.com/a)').html).toBe('عکس (<a href="https://example.com/a">https://example.com/a</a>)')
    expect(telegramFromMarkdown('![](/Weblogs/content/x/a.png)').html).toMatch(
      /^عکس \(<a href="(https?:\/\/[^"/]+\/Weblogs\/content\/x\/a\.png)">\1<\/a>\)$/,
    )
    expect(telegramFromMarkdown('![](./a.png)').html).toBe('عکس')
  })

  it('gives a video and a sound their address as well, after the label, in the HTML and in the plain text', () => {
    const video = telegramFromMarkdown('::video{link="https://example.com/x/clip.mp4"}')
    expect(video.html).toBe('clip.mp4 (<a href="https://example.com/x/clip.mp4">https://example.com/x/clip.mp4</a>)')
    expect(video.text).toBe('clip.mp4 (https://example.com/x/clip.mp4)')
    expect(telegramFromMarkdown('::audio{link="https://example.com/m.mp3"}').html).toBe('m.mp3 (<a href="https://example.com/m.mp3">https://example.com/m.mp3</a>)')
    expect(telegramFromMarkdown('![](https://example.com/a)').text).toBe('عکس (https://example.com/a)')
  })

  it('turns --- into a long line of dashes and `--- text ---` into a line with the text in the middle', () => {
    const line = '-'.repeat(42)
    expect(telegramFromMarkdown('الف\n\n---\n\nب').text).toBe(`الف\n\n${line}\n\nب`)
    expect(telegramFromMarkdown('--- سلام دنیا ---').text).toBe(`${'-'.repeat(14)} سلام دنیا ${'-'.repeat(14)}`)
  })
})

describe('links inside the page (pageUrl)', () => {
  const pageUrl = 'https://example.com/Weblogs/media/a/b'

  it('makes #section and #t=… links work from outside the page', () => {
    const { html, text } = telegramFromMarkdown('[بخش](#دلیل-پاسخ) و [دقیقه](#t=2m30s)', { pageUrl })
    expect(html).toContain(`بخش (<a href="${pageUrl}#دلیل-پاسخ">${pageUrl}#دلیل-پاسخ</a>)`)
    expect(html).toContain(`دقیقه (<a href="${pageUrl}#t=2m30s">${pageUrl}#t=2m30s</a>)`)
    expect(text).toContain(`بخش (${pageUrl}#دلیل-پاسخ)`)
  })

  it('without a page address such a link keeps only its words', () => {
    expect(telegramFromMarkdown('[بخش](#x)').html).toBe('بخش')
  })
})

describe('links: false (a copy for groups)', () => {
  const options = { links: false }

  it('keeps only the words of a link, and no address anywhere', () => {
    const { html, text } = telegramFromMarkdown('ببین [اینجا](https://example.com/a) را', options)
    expect(html).toBe('ببین اینجا را')
    expect(text).toBe('ببین اینجا را')
  })

  it('writes pictures, videos and sounds as labels only', () => {
    const { html, text } = telegramFromMarkdown('![](https://example.com/a.png)\n\n::video{link="https://example.com/c.mp4"}', options)
    expect(html).toBe('عکس<br><br>c.mp4')
    expect(text).toBe('عکس\n\nc.mp4')
  })

  it('removes an address that is written in the text, and the source link of a source card', () => {
    expect(telegramFromMarkdown('منبع: https://example.com/x/y دیگر', options).text).toBe('منبع: دیگر')
    const card = telegramFromMarkdown(':::source{site="سایت" title="عنوان" url="https://example.com/s"}\nمتن\n:::', options)
    expect(card.text).not.toContain('http')
    expect(card.text).not.toContain('مشاهده در منبع')
  })

  it('does not leak into the next copy', () => {
    telegramFromMarkdown('[a](https://example.com)', options)
    expect(telegramFromMarkdown('[a](https://example.com)').html).toBe('a (<a href="https://example.com">https://example.com</a>)')
  })
})

describe('alt text of pictures, videos and sounds', () => {
  it('is written instead of «عکس» / the file name, followed by the address of the file', () => {
    const picture = telegramFromMarkdown('![سند امام با امام](https://cdn.steadylink.io/a/8de51601-b703-4c7d-a9cf-3858245b2112)')
    expect(picture.html).toBe(
      'سند امام با امام (<a href="https://cdn.steadylink.io/a/8de51601-b703-4c7d-a9cf-3858245b2112">https://cdn.steadylink.io/a/8de51601-b703-4c7d-a9cf-3858245b2112</a>)',
    )
    expect(picture.text).toBe('سند امام با امام (https://cdn.steadylink.io/a/8de51601-b703-4c7d-a9cf-3858245b2112)')

    const video = telegramFromMarkdown('::video{link="https://example.com/v/clip.mp4" alt="فیلم سخنرانی"}')
    expect(video.html).toBe('فیلم سخنرانی (<a href="https://example.com/v/clip.mp4">https://example.com/v/clip.mp4</a>)')
    expect(telegramFromMarkdown('![فیلم دیگر](https://example.com/b.mp4)').html).toBe('فیلم دیگر (<a href="https://example.com/b.mp4">https://example.com/b.mp4</a>)')
  })

  it('is just the words when the file has no address, and in a copy without links', () => {
    expect(telegramFromMarkdown('![عکس پروژه](./a.png)').text).toBe('عکس پروژه')
    expect(telegramFromMarkdown('![سند](https://example.com/a.png)', { links: false }).text).toBe('سند')
  })

  it('does not take a number, and pictures without alt are numbered among themselves', () => {
    const text = telegramFromMarkdown('![الف](a.png)\n\n![](b.png)\n\n![ب](c.png)\n\n![](d.png)').text
    expect(text).toBe('الف\n\nعکس اول\n\nب\n\nعکس دوم')
  })
})

describe('telegramBlocks (selection mode)', () => {
  const markdown = '# عنوان\n\nپاراگراف اول با [لینک](https://example.com/a)\n\n## بخش\n\nپاراگراف دوم\n\n> نقل'
  const range = (needle: string) => ({ start: markdown.indexOf(needle), end: markdown.indexOf(needle) + needle.length })

  it('copies only the chosen blocks, each by itself (a heading is not its whole section), in article order', () => {
    const payload = telegramBlocks(markdown, [range('پاراگراف دوم'), range('## بخش')])
    expect(payload?.html).toBe('<b>بخش</b><br><br>پاراگراف دوم')
    expect(payload?.text).toBe('**بخش**\n\nپاراگراف دوم')
  })

  it('keeps links, or leaves them out when asked', () => {
    expect(telegramBlocks(markdown, [range('پاراگراف اول')])?.html).toContain('لینک (<a href="https://example.com/a">https://example.com/a</a>)')
    expect(telegramBlocks(markdown, [range('پاراگراف اول')], { links: false })?.html).toBe('پاراگراف اول با لینک')
  })

  it('copies a quote as a quote', () => {
    expect(telegramBlocks(markdown, [range('> نقل')])?.html).toBe('<blockquote>نقل</blockquote>')
  })

  it('gives nothing when nothing is chosen', () => {
    expect(telegramBlocks(markdown, [])).toBeNull()
  })
})
