import { describe, expect, it } from 'vitest'
import { normalizeChat, transformChatMessages } from '../src/lib/chat.ts'

interface Node {
  type: string
  value?: string
  name?: string
  children?: Node[]
  data?: { hProperties?: Record<string, string> }
}

const t = (value: string): Node => ({ type: 'text', value })
const p = (...children: Node[]): Node => ({ type: 'paragraph', children })
const item = (...children: Node[]): Node => ({ type: 'containerDirective', name: 'item', children })
const plain = (node: Node): string => node.value ?? (node.children ?? []).map(plain).join('')

function run(node: Node): Node[] {
  transformChatMessages({ type: 'root', children: [node] })
  return node.children ?? []
}

/** `CHAT[label|index:text ; …]` for a chat thread, `P:text` for anything else. */
function summary(nodes: Node[]): string[] {
  return nodes.map((node) =>
    node.type === 'chatThread'
      ? `CHAT[${(node.children ?? []).map((message) => `${message.data?.hProperties?.chatLabel}|${message.data?.hProperties?.chatIndex}:${(message.children ?? []).map(plain).join('¶')}`).join(' ; ')}]`
      : `P:${plain(node)}`,
  )
}

describe('transformChatMessages', () => {
  it('turns consecutive سوال/جواب lines into bubbles and keeps text outside the parentheses as normal text', () => {
    const kids = run(item(p(t('سوال1 : (سلام چطوری؟)\nجواب1 : (خوبم ممنون)\nج2: (باشه)\nاین بیرون پرانتز است'))))
    expect(summary(kids)).toEqual(['CHAT[سوال ۱|0:سلام چطوری؟ ; جواب ۱|1:خوبم ممنون ; جواب ۲|2:باشه]', 'P:این بیرون پرانتز است'])
  })

  it('understands the short markers س1 / ج1, with text before and after', () => {
    const kids = run(item(p(t('مقدمه\nس1 : (اول)\nج1 : (دوم) توضیح بعدی'))))
    expect(summary(kids)).toEqual(['P:مقدمه', 'CHAT[سوال ۱|0:اول ; جواب ۱|1:دوم]', 'P:توضیح بعدی'])
  })

  it('does not end a bubble at a nested parenthesis, an honorific or a list number', () => {
    const kids = run(item(p(t('سوال: (آیا پیامبر (ص) گفت؟)\nج: (دلایل: ۱) الف ۲) ب)'))))
    expect(summary(kids)).toEqual(['CHAT[سوال|0:آیا پیامبر (ص) گفت؟ ; جواب|1:دلایل: ۱) الف ۲) ب]'])
  })

  it('keeps inline formatting inside the bubble', () => {
    const strong: Node = { type: 'strong', children: [t('مهم')] }
    const kids = run(item(p(t('جواب : (این '), strong, t(' است)'))))
    expect(plain(kids[0].children?.[0] as Node)).toBe('این مهم است')
  })

  it('lets one answer span several paragraphs and a list', () => {
    const list: Node = { type: 'list', children: [{ type: 'listItem', children: [p(t('مورد'))] }] }
    const kids = run(item(p(t('ج1 : (پاراگراف اول')), p(t('پاراگراف دوم')), list, p(t('پایان)')), p(t('بعد از چت'))))
    expect(summary(kids)).toEqual(['CHAT[جواب ۱|0:پاراگراف اول¶پاراگراف دوم¶مورد¶پایان]', 'P:بعد از چت'])
  })

  it('leaves the item exactly as written when a parenthesis is never closed', () => {
    const unclosed = item(p(t('س1 : (بدون بسته')), p(t('ادامه')))
    const before = JSON.stringify(unclosed)
    run(unclosed)
    expect(JSON.stringify(unclosed)).toBe(before)
  })

  it('leaves ordinary items and look-alike text alone', () => {
    const normal = item(p(t('این یک متن عادی است. ج را ببین: (نه) و سوال هم هست')))
    const before = JSON.stringify(normal)
    run(normal)
    expect(JSON.stringify(normal)).toBe(before)
  })

  it('does not touch a modal inside the item', () => {
    const modal: Node = { type: 'containerDirective', name: 'modal', children: [p(t('ج1 : (این داخل مودال است)'))] }
    const kids = run(item(p(t('س1 : (سوال)')), modal))
    expect(kids[1]).toBe(modal)
    expect(plain(modal)).toBe('ج1 : (این داخل مودال است)')
  })

  it('only treats a marker at the start of a line as a bubble', () => {
    const kids = run(item(p(t('متن سوال1 : (نه)\nولی\nج : (بله)'))))
    expect(summary(kids)).toEqual(['P:متن سوال1 : (نه)\nولی', 'CHAT[جواب|0:بله]'])
  })
})

describe('media inside a bubble', () => {
  const directive = (name: string, attributes: Record<string, string>): Node => ({ type: 'leafDirective', name, attributes, children: [] } as Node)

  it('keeps pictures / video / sound nodes inside the bubble', () => {
    const image: Node = { type: 'image' }
    const kids = run(item(p(t('ج1 : (ببین '), image, t(')'))))
    const message = kids[0].children?.[0]
    expect(message?.children?.[0].children?.map((child) => child.type)).toEqual(['text', 'image'])
  })

  it('keeps a lone ::video / ::audio line between the parentheses in the bubble', () => {
    const kids = run(item(p(t('ج1 : (ببین')), directive('video', { link: 'a.mp4' }), p(t(')'))))
    const blocks = kids[0].children?.[0].children ?? []
    expect(blocks.map((block) => block.type)).toEqual(['paragraph', 'leafDirective'])
  })

  it('turns ::video{…} / ::audio{…} written in the middle of the text into media blocks', () => {
    const kids = run(item(p(t('ج1 : (ببین ::video{link="a (1).mp4", cover="c.jpg"} و گوش کن ::audio{link="b.mp3"} تمام) بیرون'))))
    const blocks = kids[0].children?.[0].children ?? []
    expect(blocks.map((block) => block.type)).toEqual(['paragraph', 'leafDirective', 'paragraph', 'leafDirective', 'paragraph'])
    expect(blocks[1]).toMatchObject({ name: 'video', attributes: { link: 'a (1).mp4', cover: 'c.jpg' } })
    expect(blocks[3]).toMatchObject({ name: 'audio', attributes: { link: 'b.mp3' } })
    expect(plain(blocks[4])).toBe('تمام')
    expect(plain(kids[1])).toBe('بیرون')
  })
})

describe('normalizeChat: the ::chat element', () => {
  it('turns a ::chat block of a(…)b(…)(…) messages into one container with a message each; a bare (…) continues the same side', () => {
    expect(normalizeChat('متن\n::chat\na(سلام)b(چطوری)a(خوبی تو چطوری)(چخبر)\n::\nبعد')).toBe(
      [
        'متن',
        ':::chat',
        ':::msg{side="a"}',
        'سلام',
        ':::',
        ':::msg{side="b"}',
        'چطوری',
        ':::',
        ':::msg{side="a"}',
        'خوبی تو چطوری',
        ':::',
        ':::msg{side="a"}',
        'چخبر',
        ':::',
        ':::',
        'بعد',
      ].join('\n'),
    )
  })

  it('keeps the names of the sides, and lets a message run over several lines with a list, a quote and a picture', () => {
    const out = normalizeChat('::chat{a="علی" b="رضا"}\na(\n    یک (ص) پیام\n\n    > نقل\n    > ترجمه\n\n    ![سند](https://x/y.png)\n)\nb(- الف\n- ب)\n::')
    expect(out.split('\n')).toEqual([
      ':::chat{a="علی" b="رضا"}',
      ':::msg{side="a"}',
      'یک (ص) پیام',
      '',
      '> نقل',
      '> ترجمه',
      '',
      '![سند](https://x/y.png)',
      ':::',
      ':::msg{side="b"}',
      '- الف',
      '- ب',
      ':::',
      ':::',
    ])
  })

  it('does not count parentheses in code, in a media directive or in a list number', () => {
    const out = normalizeChat('::chat\na(پیام `)` و ::video{link="a (1).mp4"} و ۱) الف)\n::')
    expect(out).toContain('پیام `)` و ::video{link="a (1).mp4"} و ۱) الف')
  })

  it('leaves a block untouched when it is not made only of messages, or is never closed', () => {
    expect(normalizeChat('::chat\nمتن سرگردان a(x)\n::')).toBe('::chat\nمتن سرگردان a(x)\n::')
    expect(normalizeChat('::chat\na(بدون بسته\n::')).toBe('::chat\na(بدون بسته\n::')
    expect(normalizeChat('::chat\na(x)')).toBe('::chat\na(x)')
  })

  it('does not expand a ::chat inside a code fence', () => {
    const code = '```\n::chat\na(x)\n::\n```'
    expect(normalizeChat(code)).toBe(code)
  })
})

describe('normalizeChat: indented messages of an accordion item', () => {
  it('moves the lines back to the margin, so a quote or a picture after a blank line is not a code block', () => {
    const source = ':::item{title="t"}\nج4: (\n    همینه\n\n    > نقل\n\n    ![](a.png)\n)\nج5: (تک‌خطی)\n:::'
    expect(normalizeChat(source).split('\n')).toEqual([
      ':::item{title="t"}',
      'ج4: (',
      'همینه',
      '',
      '> نقل',
      '',
      '![](a.png)',
      ')',
      'ج5: (تک‌خطی)',
      ':::',
    ])
  })

  it('keeps the relative indentation of a nested list, and leaves other text alone', () => {
    const source = ':::item{title="t"}\nس1: (\n    - الف\n      - ب\n)\n:::'
    expect(normalizeChat(source)).toContain('- الف\n  - ب')
    expect(normalizeChat('ج: (\n    کد\n)')).toBe('ج: (\n    کد\n)')
  })
})

describe('transformChatMessages: the ::chat element', () => {
  const message = (side: string, text: string): Node => ({
    type: 'containerDirective',
    name: 'msg',
    attributes: { side },
    children: [p(t(text))],
  } as Node)
  const chat = (attributes: Record<string, string>, ...children: Node[]): Node => ({ type: 'containerDirective', name: 'chat', attributes, children } as Node)

  it('makes a thread whose bubbles know their place in a run of one side', () => {
    const node = chat({}, message('a', 'یک'), message('a', 'دو'), message('b', 'سه'), message('a', 'چهار'))
    const kids = run(node)
    expect(node.type).toBe('chatThread')
    const groups = kids.map((kid) => kid.data?.hProperties?.chatGroup)
    expect(groups).toEqual(['first', 'last', 'single', 'single'])
    expect(kids.map((kid) => kid.data?.hProperties?.chatRole)).toEqual(['question', 'question', 'answer', 'question'])
  })

  it('gives an avatar and a name only when the sides were named', () => {
    const named = run(chat({ a: 'علی' }, message('a', 'سلام'), message('b', 'سلام')))
    expect(named[0].data?.hProperties).toMatchObject({ chatLabel: 'علی', chatAvatar: 'letter', chatInitial: 'ع' })
    expect(named[1].data?.hProperties).toMatchObject({ chatLabel: '', chatAvatar: 'none' })
    const plainChat = run(chat({}, message('a', 'سلام')))
    expect(plainChat[0].data?.hProperties?.chatAvatar).toBe('none')
  })
})
