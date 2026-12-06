export interface MarkdownBlock {
  start: number
  end: number
  text: string
}

interface SourceLine {
  start: number
  contentEnd: number
  nextStart: number
  text: string
}

const isBlank = (line: SourceLine): boolean => /^[ \t]*$/.test(line.text)
const isListLine = (line: string): boolean => /^\s*(?:[-*+]\s+|\d+[.)]\s+)/.test(line) || /^\s{2,}\S/.test(line)
const isListMarker = (line: string): boolean => /^\s*(?:[-*+]\s+|\d+[.)]\s+)/.test(line)

function sourceLines(markdown: string): SourceLine[] {
  const result: SourceLine[] = []
  let start = 0
  while (start < markdown.length) {
    const newline = markdown.indexOf('\n', start)
    const nextStart = newline < 0 ? markdown.length : newline + 1
    const contentEnd = newline < 0 ? markdown.length : newline > start && markdown[newline - 1] === '\r' ? newline - 1 : newline
    result.push({ start, contentEnd, nextStart, text: markdown.slice(start, contentEnd) })
    start = nextStart
  }
  if (markdown.length === 0) return []
  return result
}

function fencedMarker(line: string): { character: '`' | '~'; length: number } | null {
  const match = /^\s*(`{3,}|~{3,})/.exec(line)
  return match ? { character: match[1][0] as '`' | '~', length: match[1].length } : null
}

function isDirectiveOpen(line: string): boolean {
  return /^:{3,}[A-Za-z][\w-]*(?:\s|\{|$)/.test(line.trim())
}

function isDirectiveClose(line: string): boolean {
  return /^:{3,}\s*$/.test(line.trim())
}

function isChatOpen(line: string): boolean {
  return /^::chat(?:\s|$|\{)/.test(line.trim())
}

function isChatClose(line: string): boolean {
  return /^::\s*$/.test(line.trim())
}

/** Splits Markdown into editable blocks while leaving every separator in its original source range. */
export function splitIntoBlocks(markdown: string): MarkdownBlock[] {
  if (!markdown) return [{ start: 0, end: 0, text: '' }]
  const lines = sourceLines(markdown)
  const blocks: MarkdownBlock[] = []
  let blockStart = 0
  let lastContentEnd = 0
  let fence: { character: '`' | '~'; length: number } | null = null
  let directiveDepth = 0
  let inChat = false
  let inMultilineQuote = false
  let listContext = false

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (isBlank(line)) {
      if (!fence && directiveDepth === 0 && !inChat && !inMultilineQuote) {
        let nextIndex = index + 1
        while (nextIndex < lines.length && isBlank(lines[nextIndex])) nextIndex += 1
        const nextLine = lines[nextIndex]
        const listContinuation =
          listContext &&
          nextLine !== undefined &&
          (isListMarker(nextLine.text) || /^\s{2,}\S/.test(nextLine.text))

        if (lastContentEnd > blockStart && nextLine && !listContinuation) {
          blocks.push({ start: blockStart, end: lastContentEnd, text: markdown.slice(blockStart, lastContentEnd) })
          blockStart = nextLine.start
          lastContentEnd = 0
          listContext = false
          index = nextIndex - 1
          continue
        }
      }
      continue
    }

    const marker = fencedMarker(line.text)
    if (fence) {
      if (marker && marker.character === fence.character && marker.length >= fence.length && new RegExp(`^\\s*${marker.character === '`' ? '`' : '~'}{${fence.length},}\\s*$`).test(line.text)) {
        fence = null
      }
    } else if (marker) {
      fence = marker
    } else if (inChat) {
      if (isChatClose(line.text)) inChat = false
    } else if (directiveDepth > 0) {
      if (isDirectiveOpen(line.text)) directiveDepth += 1
      else if (isDirectiveClose(line.text)) directiveDepth -= 1
    } else if (isChatOpen(line.text)) {
      inChat = true
    } else if (isDirectiveOpen(line.text)) {
      directiveDepth = 1
    } else if (inMultilineQuote) {
      if (line.text.includes('<<')) inMultilineQuote = false
    } else if (line.text.includes('>>')) {
      inMultilineQuote = !line.text.includes('<<')
    }

    lastContentEnd = line.contentEnd
    listContext = isListLine(line.text) || (listContext && /^\s{2,}\S/.test(line.text))
  }

  if (lastContentEnd > blockStart) {
    blocks.push({ start: blockStart, end: lastContentEnd, text: markdown.slice(blockStart, lastContentEnd) })
  } else if (blocks.length === 0) {
    blocks.push({ start: 0, end: markdown.length, text: markdown })
  }
  return blocks
}
