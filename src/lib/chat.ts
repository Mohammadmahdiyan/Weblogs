/**
 * Question/answer "chat" inside an accordion item. In Markdown:
 *
 *   :::item{title="..."}
 *   سوال1 : (متن سوال)
 *   جواب1 : (متن جواب)
 *   ج2 : (جواب بعدی
 *   که می‌تواند چند پاراگراف باشد)
 *   متن بیرون از پرانتز = متن معمولی آکاردئون
 *   :::
 *
 * `سوال` / `س` start a question bubble, `جواب` / `ج` an answer bubble; the number is optional.
 * Only text INSIDE the parentheses goes into a bubble; everything else stays ordinary text.
 * Nested parentheses are fine: `(ص)` inside a bubble does not end it, and neither does a list
 * marker such as `۱) ...`. A message whose parenthesis is never closed leaves the item untouched.
 *
 * A bubble may also hold pictures, videos and sound: `![](a.jpg)`, `![](a.mp4)`, `![](a.mp3)`, or
 * `::video{link="./a.mp4", cover="./a.jpg"}` / `::audio{link="./a.mp3"}` (on their own line inside the
 * parentheses, or in the middle of the text). Lists, quotes, bold and so on work as everywhere else, and a single
 * Enter is a line break. The lines of a long message may be indented (they are moved back to the margin before the
 * text is read, otherwise Markdown would take them for a code block).
 *
 * The same bubbles can be made anywhere in an article, outside an accordion item, with the `::chat` element:
 *
 *   ::chat
 *   a(سلام)b(چطوری)a(خوبی تو چطوری)(چخبر)
 *   ::
 *
 *   ::chat{a="علی" b="رضا"}
 *   a(
 *     یک پیام چندخطی
 *
 *     > با نقل‌قول
 *   )
 *   b(![](./photo.jpg))
 *   ::
 *
 * `a(…)` is one side, `b(…)` the other, and a bare `(…)` right after a message is one more bubble from the same side.
 * With names (`a="…"`, `b="…"`) the first bubble of a run shows the sender's name and the last one an avatar, like a
 * group chat; without names it looks like a private chat.
 */

interface MdNode {
  type: string
  value?: string
  name?: string
  attributes?: Record<string, string>
  children?: MdNode[]
  data?: Record<string, unknown>
}

type Role = 'question' | 'answer'

interface OpenMessage {
  role: Role
  number: string
  blocks: MdNode[]
  inline: MdNode[]
  depth: number
}

type Output = { node: MdNode } | { message: { role: Role; number: string; blocks: MdNode[] } }

const MARKER = /[ \t]*(سوال|س|جواب|ج)[ \t]*([0-9۰-۹٠-٩]*)[ \t]*[:：][ \t]*\(/uy
const DIGITS = '۰۱۲۳۴۵۶۷۸۹'

function persianDigits(value: string): string {
  return value.replace(/[0-9]/g, (digit) => DIGITS[Number(digit)]).replace(/[٠-٩]/g, (digit) => DIGITS[digit.charCodeAt(0) - 0x660])
}

const textNode = (value: string): MdNode => ({ type: 'text', value })

/**
 * `::video{…}` / `::audio{…}` written INSIDE a message, on the same line as other text:
 * `ج1 : (ببین ::video{link="./a.mp4", cover="./a.jpg"})`. Markdown only recognises these directives on a line of
 * their own, so here they are found by hand and turned into the same node the parser makes for a lone line.
 */
const MEDIA_DIRECTIVE = /::(video|audio)\{((?:"[^"]*"|'[^']*'|[^}"'])*)\}/uy
const MEDIA_DIRECTIVE_ANYWHERE = /::(video|audio)\{((?:"[^"]*"|'[^']*'|[^}"'])*)\}/gu

function parseAttributes(source: string): Record<string, string> {
  const attributes: Record<string, string> = {}
  for (const match of source.matchAll(/([A-Za-z_][\w-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s,}]+)))?/gu)) {
    attributes[match[1]] = match[2] ?? match[3] ?? match[4] ?? ''
  }
  return attributes
}

/** Adds text that belongs to an open message; media directives in it become blocks of their own. */
function pushMessageText(message: OpenMessage, text: string): void {
  let last = 0
  for (const match of text.matchAll(MEDIA_DIRECTIVE_ANYWHERE)) {
    const before = text.slice(last, match.index)
    if (before) message.inline.push(textNode(before))
    const inline = trimInline(message.inline)
    if (inline.length) message.blocks.push({ type: 'paragraph', children: inline })
    message.inline = []
    message.blocks.push({ type: 'leafDirective', name: match[1], attributes: parseAttributes(match[2]), children: [] })
    last = match.index + match[0].length
  }
  if (last < text.length) message.inline.push(textNode(text.slice(last)))
}

/** `۱) متن` / `۲) متن`: a numbering (digit(s) after a space, text after it), not the end of the message. */
function isListMarker(text: string, index: number): boolean {
  const before = text.slice(Math.max(0, index - 3), index)
  const after = text.slice(index + 1, index + 3)
  return /(?:^|\s)[0-9۰-۹٠-٩]{1,2}$/u.test(before) && /^[ \t]+\S/u.test(after)
}

/** Index of the parenthesis that closes the open message, or -1 (depth is carried to the next text node). */
function findClose(text: string, from: number, open: OpenMessage): number {
  for (let index = from; index < text.length; index += 1) {
    const character = text[index]
    if (character === ':') {
      // The parentheses inside `::video{link="a (1).mp4"}` are part of the file name, not of the message.
      MEDIA_DIRECTIVE.lastIndex = index
      const media = MEDIA_DIRECTIVE.exec(text)
      if (media) {
        index += media[0].length - 1
        continue
      }
    }
    if (character === '(') open.depth += 1
    else if (character === ')' && !isListMarker(text, index)) {
      open.depth -= 1
      if (open.depth === 0) return index
    }
  }
  return -1
}

/** Start of the next `سوال…: (` that begins a line, at or after `from`. */
function findMarker(text: string, from: number, atLineStart: boolean): { index: number; match: RegExpExecArray } | null {
  let index = from
  while (index <= text.length) {
    const lineStart = index === 0 ? atLineStart : text[index - 1] === '\n'
    if (lineStart) {
      MARKER.lastIndex = index
      const match = MARKER.exec(text)
      if (match) return { index, match }
    }
    const newline = text.indexOf('\n', index)
    if (newline < 0) return null
    index = newline + 1
  }
  return null
}

/** Removes the whitespace/newlines around a run of inline nodes; returns [] when nothing is left. */
function trimInline(nodes: MdNode[]): MdNode[] {
  const result = nodes.map((node) => ({ ...node }))
  while (result.length && result[0].type === 'text' && !result[0].value?.trim()) result.shift()
  while (result.length && result[result.length - 1].type === 'text' && !result[result.length - 1].value?.trim()) result.pop()
  if (result.length && result[0].type === 'text') result[0].value = result[0].value?.replace(/^\s+/, '')
  const last = result.length - 1
  if (last >= 0 && result[last].type === 'text') result[last].value = result[last].value?.replace(/\s+$/, '')
  return result
}

function scanParagraph(paragraph: MdNode, carried: OpenMessage | null, output: Output[]): OpenMessage | null {
  let open = carried
  const outside: MdNode[] = []
  let atLineStart = true

  const flushOutside = () => {
    const inline = trimInline(outside)
    if (inline.length) output.push({ node: { type: 'paragraph', children: inline } })
    outside.length = 0
  }
  const finishMessage = (message: OpenMessage) => {
    const inline = trimInline(message.inline)
    const blocks = inline.length ? [...message.blocks, { type: 'paragraph', children: inline }] : message.blocks
    output.push({ message: { role: message.role, number: message.number, blocks } })
  }

  for (const child of paragraph.children ?? []) {
    if (child.type !== 'text') {
      if (open) open.inline.push(child)
      else {
        outside.push(child)
        atLineStart = child.type === 'break'
      }
      continue
    }

    const text = child.value ?? ''
    let cursor = 0
    while (cursor < text.length) {
      if (open) {
        const end = findClose(text, cursor, open)
        if (end < 0) {
          pushMessageText(open, text.slice(cursor))
          cursor = text.length
        } else {
          if (end > cursor) pushMessageText(open, text.slice(cursor, end))
          finishMessage(open)
          open = null
          cursor = end + 1
          atLineStart = false
        }
        continue
      }

      const found = findMarker(text, cursor, atLineStart)
      if (!found) {
        outside.push(textNode(text.slice(cursor)))
        cursor = text.length
        break
      }
      if (found.index > cursor) outside.push(textNode(text.slice(cursor, found.index)))
      flushOutside()
      const word = found.match[1]
      open = {
        role: word === 'سوال' || word === 'س' ? 'question' : 'answer',
        number: found.match[2],
        blocks: [],
        inline: [],
        depth: 1,
      }
      cursor = found.index + found.match[0].length
    }
    atLineStart = text.endsWith('\n') || (!text.trim() && atLineStart)
    if (open) atLineStart = false
  }

  if (open) {
    // The message continues in the next block (a long answer with several paragraphs).
    const inline = trimInline(open.inline)
    if (inline.length) open.blocks.push({ type: 'paragraph', children: inline })
    open.inline = []
  }
  flushOutside()
  return open
}

/**
 * Tells every bubble of a thread where it stands in a run of bubbles from the same side (`chatGroup`: single / first /
 * middle / last, so the corners and the tail can be drawn like Telegram does) and what avatar it carries.
 * `qa`: the question/answer chat of an accordion item (the asker's letter «س», the answerer's profile picture);
 * `chat`: the `::chat` element (an avatar with the first letter of the sender's name, only when names were given).
 */
function finishThread(thread: MdNode, kind: 'qa' | 'chat'): void {
  const messages = thread.children ?? []
  const roleOf = (message: MdNode | undefined) => (message?.data?.hProperties as Record<string, string> | undefined)?.chatRole
  messages.forEach((message, index) => {
    const role = roleOf(message)
    const sameBefore = index > 0 && roleOf(messages[index - 1]) === role
    const sameAfter = index < messages.length - 1 && roleOf(messages[index + 1]) === role
    const properties = (message.data?.hProperties ?? {}) as Record<string, string>
    properties.chatGroup = !sameBefore && !sameAfter ? 'single' : !sameBefore ? 'first' : !sameAfter ? 'last' : 'middle'
    if (kind === 'qa') {
      properties.chatAvatar = role === 'question' ? 'letter' : 'profile'
      properties.chatInitial = 'س'
    } else {
      const name = properties.chatName ?? ''
      properties.chatAvatar = name ? 'letter' : 'none'
      properties.chatInitial = Array.from(name)[0] ?? ''
    }
    message.data = { ...message.data, hProperties: properties }
  })
  thread.data = { ...thread.data, hProperties: { ...(thread.data?.hProperties as Record<string, string> | undefined), chatKind: kind } }
}

function buildChildren(output: Output[]): MdNode[] {
  const children: MdNode[] = []
  let thread: MdNode | null = null

  for (const entry of output) {
    if ('node' in entry) {
      thread = null
      children.push(entry.node)
      continue
    }
    const { role, number, blocks } = entry.message
    if (blocks.length === 0) continue
    if (!thread) {
      thread = { type: 'chatThread', data: { hName: 'mdx-chat' }, children: [] }
      children.push(thread)
    }
    const label = `${role === 'question' ? 'سوال' : 'جواب'}${number ? ` ${persianDigits(number)}` : ''}`
    thread.children?.push({
      type: 'chatMessage',
      data: { hName: 'mdx-chatmsg', hProperties: { chatRole: role, chatLabel: label, chatIndex: String(thread.children.length) } },
      children: blocks,
    })
  }
  for (const child of children) if (child.type === 'chatThread') finishThread(child, 'qa')
  return children
}

function transformItem(item: MdNode): void {
  const output: Output[] = []
  let open: OpenMessage | null = null

  for (const block of item.children ?? []) {
    if (block.type === 'paragraph') open = scanParagraph(block, open, output)
    else if (open) open.blocks.push(block)
    else output.push({ node: block })
  }

  // An unclosed parenthesis, or no message at all: leave the item exactly as it was written.
  if (open || !output.some((entry) => 'message' in entry)) return
  item.children = buildChildren(output)
}

/** `:::chat` with its `:::msg{side="a"}` messages (made by `normalizeChat`) → one chat thread. */
function transformChatContainer(node: MdNode): void {
  const names = { a: (node.attributes?.a ?? '').trim(), b: (node.attributes?.b ?? '').trim() }
  const messages = (node.children ?? []).filter((child) => child.type === 'containerDirective' && child.name === 'msg')
  node.type = 'chatThread'
  delete node.name
  delete node.attributes
  node.data = { hName: 'mdx-chat' }
  node.children = messages.map((message, index) => {
    const side = message.attributes?.side === 'b' ? 'b' : 'a'
    const name = names[side]
    return {
      type: 'chatMessage',
      data: {
        hName: 'mdx-chatmsg',
        hProperties: { chatRole: side === 'a' ? 'question' : 'answer', chatLabel: name, chatName: name, chatIndex: String(index) },
      },
      children: message.children ?? [],
    }
  })
  finishThread(node, 'chat')
}

/**
 * Turns question/answer lines inside accordion items, and the `::chat` element anywhere, into chat nodes
 * (hast names `mdx-chat` / `mdx-chatmsg`).
 */
export function transformChatMessages(tree: MdNode): void {
  const visit = (node: MdNode) => {
    for (const child of node.children ?? []) visit(child)
    if (node.type === 'containerDirective' && node.name === 'item') transformItem(node)
    else if (node.type === 'containerDirective' && node.name === 'chat') transformChatContainer(node)
  }
  visit(tree)
}


// ───────────────────────────── the source, before it is parsed

const CODE_FENCE_LINE = /^\s{0,3}(`{3,}|~{3,})/
const CHAT_OPEN = /^\s{0,3}::chat(?:\{([^}\n]*)\})?[ \t]*\r?$/u
const CHAT_CLOSE = /^\s{0,3}::[ \t]*\r?$/
/** `س1: (` at the start of a line; the match ends right after the `(`. */
const MESSAGE_START = /^[ \t]*(?:سوال|س|جواب|ج)[ \t]*[0-9۰-۹٠-٩]*[ \t]*[:：][ \t]*\(/u

/**
 * Index of the `)` that closes a message whose text starts at `from` (just after its `(`), or -1. Parentheses inside
 * a code fence, a `code span` or a media directive do not count, nor does a list number such as `۱)`.
 */
function findMessageEnd(text: string, from: number): number {
  let depth = 1
  for (let index = from; index < text.length; index += 1) {
    const character = text[index]
    const atLineStart = index === 0 || text[index - 1] === '\n'
    if (atLineStart) {
      const fence = text.slice(index, text.indexOf('\n', index) < 0 ? undefined : text.indexOf('\n', index)).match(CODE_FENCE_LINE)
      if (fence) {
        // Skip to the line that closes the fence (or to the end of the text).
        let cursor = text.indexOf('\n', index)
        while (cursor >= 0) {
          const next = text.indexOf('\n', cursor + 1)
          const line = text.slice(cursor + 1, next < 0 ? undefined : next)
          if (new RegExp(`^\\s{0,3}\\${fence[1][0]}{${fence[1].length},}\\s*$`).test(line)) break
          cursor = next
        }
        if (cursor < 0) return -1
        index = cursor
        continue
      }
    }
    if (character === '`') {
      let run = 1
      while (text[index + run] === '`') run += 1
      const close = text.indexOf('`'.repeat(run), index + run)
      if (close >= 0) {
        index = close + run - 1
        continue
      }
    }
    if (character === ':') {
      MEDIA_DIRECTIVE.lastIndex = index
      const media = MEDIA_DIRECTIVE.exec(text)
      if (media) {
        index += media[0].length - 1
        continue
      }
    }
    if (character === '(') depth += 1
    else if (character === ')' && !isListMarker(text, index)) {
      depth -= 1
      if (depth === 0) return index
    }
  }
  return -1
}

/**
 * The text of a message with the indentation of its lines taken off. Written as `ج1: (` and then lines indented by
 * four spaces, a quote, a picture or a list that follows a blank line would be a code block to Markdown.
 * `text` is what stands between the parentheses; the first line is what follows the `(`.
 */
function dedentMessage(text: string): string {
  const lines = text.replace(/\t/g, '    ').split('\n')
  const first = lines[0]
  const rest = lines.slice(1)
  const indents = rest.filter((line) => line.trim()).map((line) => (line.match(/^ */) as RegExpMatchArray)[0].length)
  const margin = indents.length ? Math.min(...indents) : 0
  const body = [first.trim() ? first.trimStart() : null, ...rest.map((line) => (line.trim() ? line.slice(margin) : ''))].filter(
    (line): line is string => line !== null,
  )
  while (body.length && !body[0].trim()) body.shift()
  while (body.length && !body[body.length - 1].trim()) body.pop()
  return body.map((line) => line.replace(/\s+$/, '')).join('\n')
}

interface ChatSource {
  side: 'a' | 'b'
  text: string
}

/** `a(…)b(…)(…)` → the messages, or null when the text is not made only of messages. */
function parseChatBody(body: string): ChatSource[] | null {
  const messages: ChatSource[] = []
  let index = 0
  let last: 'a' | 'b' | null = null
  for (;;) {
    while (index < body.length && /\s/.test(body[index])) index += 1
    if (index >= body.length) break
    let side: 'a' | 'b'
    const marker = /([aAbB])[ \t]*\(/y
    marker.lastIndex = index
    const found = marker.exec(body)
    if (found) {
      side = found[1].toLowerCase() as 'a' | 'b'
      index += found[0].length
    } else if (body[index] === '(') {
      side = last ?? 'a'
      index += 1
    } else {
      return null
    }
    const end = findMessageEnd(body, index)
    if (end < 0) return null
    const text = dedentMessage(body.slice(index, end))
    if (text) messages.push({ side, text })
    last = side
    index = end + 1
  }
  return messages.length > 0 ? messages : null
}

/** The `::chat … ::` blocks as nested containers, which the directive parser then reads like any other. */
function expandChatBlocks(markdown: string): string {
  if (!markdown.includes('::chat')) return markdown
  const lines = markdown.split('\n')
  const output: string[] = []
  let fence: string | null = null

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const codeFence = line.match(CODE_FENCE_LINE)
    if (codeFence) {
      const marker = codeFence[1]
      if (fence === null) fence = marker
      else if (marker[0] === fence[0] && marker.length >= fence.length && line.trim() === marker) fence = null
      output.push(line)
      continue
    }
    const open = fence === null ? line.match(CHAT_OPEN) : null
    if (!open) {
      output.push(line)
      continue
    }
    let close = index + 1
    while (close < lines.length && !CHAT_CLOSE.test(lines[close])) close += 1
    const messages = close < lines.length ? parseChatBody(lines.slice(index + 1, close).join('\n')) : null
    // Not made only of messages (or never closed): left as written, so nothing the author typed disappears.
    if (!messages) {
      output.push(line)
      continue
    }
    output.push(`:::chat${open[1] ? `{${open[1]}}` : ''}`)
    for (const message of messages) output.push(`:::msg{side="${message.side}"}`, ...message.text.split('\n'), ':::')
    output.push(':::')
    index = close
  }
  return output.join('\n')
}

/** Moves the indented lines of the long messages of an accordion item back to the margin (see `dedentMessage`). */
function dedentItemMessages(markdown: string): string {
  if (!/[:：][ \t]*\(/.test(markdown)) return markdown
  const lines = markdown.split('\n')
  const output: string[] = []
  const stack: string[] = []
  let fence: string | null = null

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const codeFence = line.match(CODE_FENCE_LINE)
    if (codeFence) {
      const marker = codeFence[1]
      if (fence === null) fence = marker
      else if (marker[0] === fence[0] && marker.length >= fence.length && line.trim() === marker) fence = null
      output.push(line)
      continue
    }
    if (fence !== null) {
      output.push(line)
      continue
    }
    const opened = line.match(/^\s{0,3}:{3,}([A-Za-z][\w-]*)/)
    if (opened) {
      stack.push(opened[1])
      output.push(line)
      continue
    }
    if (/^\s{0,3}:{3,}[ \t]*\r?$/.test(line)) {
      stack.pop()
      output.push(line)
      continue
    }
    const start = stack[stack.length - 1] === 'item' ? line.match(MESSAGE_START) : null
    if (!start) {
      output.push(line)
      continue
    }
    const rest = lines.slice(index).join('\n')
    const end = findMessageEnd(rest, start[0].length)
    const body = end < 0 ? '' : rest.slice(start[0].length, end)
    if (!body.includes('\n')) {
      output.push(line)
      continue
    }
    const lineEnd = rest.indexOf('\n', end)
    const consumed = rest.slice(0, lineEnd < 0 ? undefined : lineEnd)
    const tail = rest.slice(end, lineEnd < 0 ? undefined : lineEnd)
    output.push(...`${start[0]}\n${dedentMessage(body)}\n${tail}`.split('\n'))
    index += consumed.split('\n').length - 1
  }
  return output.join('\n')
}

/** Everything about chats that has to happen to the Markdown source before it is parsed. */
export function normalizeChat(markdown: string): string {
  return dedentItemMessages(expandChatBlocks(markdown))
}
