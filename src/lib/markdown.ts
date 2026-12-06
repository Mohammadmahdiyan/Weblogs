import { Fragment, jsx, jsxs } from 'react/jsx-runtime'
import rehypeRaw from 'rehype-raw'
import rehypeReact, { type Options as RehypeReactOptions } from 'rehype-react'
import rehypeSlug from 'rehype-slug'
import remarkDirective from 'remark-directive'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified, type Plugin } from 'unified'
import type { Parent, Root } from 'hast'
import type {
  Root as MdastRoot,
  PhrasingContent,
} from 'mdast'
import { visit } from 'unist-util-visit'
import type { Node } from 'unist'
import { splitInline } from './inline.ts'
import { remarkDividers } from './dividers.ts'
import { transformChatMessages } from './chat.ts'
import { emojiFile, isEmoji } from './emojiRegistry.ts'
import { ITEMS_MARKER, LONG_MARKER } from './quotes.ts'
import { honorifics } from './honorifics.ts'
import { markClosingHeadings, removeClosingHeadings } from './closingHeadings.ts'

type MarkdownComponents = NonNullable<RehypeReactOptions['components']> & {
  'mdx-honorific'?: import('react').ComponentType<{
    children?: import('react').ReactNode
    file?: string
    label?: string
  }>
  'mdx-chat'?: import('react').ComponentType<{ children?: import('react').ReactNode; chatKind?: string }>
  'mdx-chatmsg'?: import('react').ComponentType<{
    children?: import('react').ReactNode
    chatRole?: string
    chatLabel?: string
    chatIndex?: string
    chatGroup?: string
    chatAvatar?: string
    chatInitial?: string
    chatName?: string
  }>
  'mdx-mini'?: import('react').ComponentType<{
    children?: import('react').ReactNode
    miniSize?: string
    miniPlacement?: string
  }>
  'mdx-emoji'?: import('react').ComponentType<{
    emojiName?: string
    emojiFile?: string
    emojiLiteral?: string
  }>
  'mdx-divider'?: import('react').ComponentType<{ children?: import('react').ReactNode; id?: string }>
  'mdx-spoiler'?: import('react').ComponentType<{
    children?: import('react').ReactNode
    animationText?: string
    hasAnimationDirective?: boolean
  }>
}
interface DirectiveNode extends Node {
  type: 'containerDirective' | 'leafDirective' | 'textDirective'
  name: string
  attributes?: Record<string, string | null>
  children?: Node[]
  data?: {
    hName?: string
    hProperties?: Record<string, unknown>
    [key: string]: unknown
  }
}

interface MediaImageNode extends Node {
  type: 'image'
  url: string
  alt: string | null
  title: string | null
  data?: DirectiveNode['data']
}

const directiveNames = new Set([
  'accordion', 'item', 'alert', 'avatar', 'badge', 'breadcrumbs', 'button', 'buttons',
  'card', 'collapse', 'modal', 'gallery', 'iconbutton', 'list', 'pagination', 'popover',
  'rating', 'select', 'skeleton', 'spinner', 'switch', 'tooltip', 'lead', 'video',
  'audio', 'suggested', 'course', 'embed', 'youtube', 'instagram', 'aparat', 'source',
])

function isDirectiveNode(node: Node): node is DirectiveNode {
  return (
    (node.type === 'containerDirective' || node.type === 'leafDirective' || node.type === 'textDirective') &&
    'name' in node && typeof node.name === 'string'
  )
}

function toReactProperty(name: string): string {
  // `ref` is reserved by React, so the `:::source{ref=""}` attribute is exposed as `reference`.
  if (name === 'ref') return 'reference'
  return name.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase())
}

function setDirectiveElement(node: DirectiveNode): void {
  const properties: Record<string, unknown> = { directiveName: node.name }
  for (const [name, value] of Object.entries(node.attributes ?? {})) {
    properties[toReactProperty(name)] = value == null || value === '' ? true : value
  }

  node.data = {
    ...node.data,
    hName: directiveNames.has(node.name) ? `mdx-${node.name}` : 'mdx-unknown',
    hProperties: properties,
  }
}

function setMediaElement(node: MediaImageNode): void {
  const pathname = node.url.split(/[?#]/, 1)[0].toLowerCase()
  const type = /\.(mp4|webm)$/.test(pathname)
    ? 'video'
    : /\.(mp3|ogg|wav|m4a)$/.test(pathname)
      ? 'audio'
      : null
  if (!type) return

  node.data = {
    ...node.data,
    hName: `mdx-${type}`,
    hProperties: {
      src: node.url,
      alt: node.alt ?? '',
      ...(node.title ? { title: node.title } : {}),
    },
  }
}

function nodePlainText(node: Node): string {
  if ('value' in node && typeof node.value === 'string') return node.value
  if ('children' in node && Array.isArray(node.children)) {
    return node.children.map((child: Node) => nodePlainText(child)).join(' ')
  }
  return ''
}

function collectFaqItems(node: Node): { question: string; answer: string }[] {
  const collected: { question: string; answer: string }[] = []
  if (isDirectiveNode(node) && node.name === 'item') {
    const question = node.attributes?.title?.trim()
    const answer = node.children?.map(nodePlainText).join(' ').replace(/\s+/g, ' ').trim() ?? ''
    if (question && answer) collected.push({ question, answer })
    return collected
  }

  if ('children' in node && Array.isArray(node.children)) {
    for (const child of node.children as Node[]) collected.push(...collectFaqItems(child))
  }
  return collected
}

/**
 * A repeated `###` (or deeper) line right where a section should end is only an end marker for copying
 * (see closingHeadings.ts): it is removed here, so it is not shown and does not take a heading id.
 * Runs before remarkHeadingLevels, which still sees the depth the author wrote.
 */
export const remarkClosingHeadings: Plugin<[], MdastRoot> = () => (tree) => {
  markClosingHeadings(tree)
  removeClosingHeadings(tree)
}

/**
 * The page's only <h1> is the frontmatter title. If (and only if) the body itself
 * contains a `# Heading`, every body heading is demoted by one level (max h6) so
 * the document outline stays valid. Bodies that start at `##` are left alone.
 */
export const remarkHeadingLevels: Plugin<[], MdastRoot> = () => (tree) => {
  let hasLevelOne = false
  visit(tree, 'heading', (node) => {
    if (node.depth === 1) hasLevelOne = true
  })
  if (!hasLevelOne) return
  visit(tree, 'heading', (node) => {
    node.depth = Math.min(6, node.depth + 1) as 1 | 2 | 3 | 4 | 5 | 6
  })
}

/**
 * Gives headings and quotes a `data-src` attribute with their start offset in the source text: clicking one copies
 * its section / the quote for Telegram, and src/lib/telegram.ts finds the block again from that offset. Runs after remarkComponents so the attribute joins the properties the directives already have.
 */
const PICKABLE_BLOCKS = new Set(['heading', 'blockquote'])

export const remarkSourceOffsets: Plugin<[], MdastRoot> = () => (tree) => {
  visit(tree, (node) => {
    const offset = node.position?.start.offset
    if (offset === undefined || !PICKABLE_BLOCKS.has(node.type)) return
    const target = node as { data?: { hProperties?: Record<string, unknown> } }
    target.data = { ...target.data, hProperties: { ...target.data?.hProperties, dataSrc: String(offset) } }
  })
}

/**
 * Wraps every top-level block of the article (paragraph, heading, list, quote, picture, component …) in
 * `<div data-block data-block-src=… data-block-end=…>` with an empty check-mark element in front. Normally the wrapper
 * changes nothing; in the selection mode of the article page (BlockSelection.tsx) each wrapper is one element that
 * can be ticked, and the two numbers say which part of the source it came from, so `telegramBlocks` can copy exactly it.
 * Runs after every other transform, so it wraps what is really shown.
 */
export const remarkBlockSelect: Plugin<[], MdastRoot> = () => (tree) => {
  type Block = MdastRoot['children'][number]
  const wrapped: Block[] = []
  for (const node of tree.children) {
    if (node.type === 'html' || node.type === 'definition') {
      wrapped.push(node)
      continue
    }
    let start = Number.POSITIVE_INFINITY
    let end = Number.NEGATIVE_INFINITY
    visit(node, (inner) => {
      const position = inner.position
      if (position?.start.offset !== undefined) start = Math.min(start, position.start.offset)
      if (position?.end.offset !== undefined) end = Math.max(end, position.end.offset)
    })
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      wrapped.push(node)
      continue
    }
    const check = { type: 'blockCheck', children: [], data: { hName: 'span', hProperties: { className: ['block-check'], ariaHidden: 'true' } } }
    const wrapper = {
      type: 'blockWrap',
      children: [check, node],
      data: { hName: 'div', hProperties: { dataBlock: '', dataBlockSrc: String(start), dataBlockEnd: String(end) } },
    }
    wrapped.push(wrapper as unknown as Block)
  }
  tree.children = wrapped
}

export const remarkComponents: Plugin<[], MdastRoot> = () => (tree) => {
  visit(tree, (node) => {
    if (isDirectiveNode(node)) setDirectiveElement(node)
    else if (node.type === 'image') setMediaElement(node as MediaImageNode)
  })

  visit(tree, (node, index, parent) => {
    if (!isDirectiveNode(node) || node.name !== 'accordion' || index === undefined || !parent) return
    node.children ??= []
    const siblingIndex = index + 1
    while (siblingIndex < parent.children.length) {
      const sibling = parent.children[siblingIndex]
      if (!isDirectiveNode(sibling) || sibling.name !== 'item') break
      node.children.push(sibling)
      parent.children.splice(siblingIndex, 1)
    }
  })

  const blockDirectives = new Set([
    'mdx-avatar', 'mdx-breadcrumbs', 'mdx-buttons', 'mdx-collapse', 'mdx-gallery',
    'mdx-iconbutton', 'mdx-list', 'mdx-modal', 'mdx-pagination', 'mdx-select',
    'mdx-skeleton', 'mdx-spinner', 'mdx-switch', 'mdx-video', 'mdx-audio',
    'mdx-embed', 'mdx-youtube', 'mdx-instagram', 'mdx-aparat',
  ])

  visit(tree, 'paragraph', (node, index, parent) => {
    if (index === undefined || !parent || node.children.length !== 1) return
    const hName = node.children[0].data?.hName
    if (typeof hName === 'string' && blockDirectives.has(hName)) {
      parent.children.splice(index, 1, node.children[0])
      return index
    }
  })

  visit(tree, 'containerDirective', (node) => {
    if (!isDirectiveNode(node)) return

    if (node.name === 'accordion') {
      const isFaq = 'faq' in (node.attributes ?? {}) || node.attributes?.title?.trim() === 'سوالات متداول'
      if (!isFaq) return
      const faqItems = collectFaqItems(node)
      node.data = {
        ...node.data,
        hProperties: { ...node.data?.hProperties, faqItems: JSON.stringify(faqItems) },
      }
      return
    }

    if (node.name !== 'suggested') return
    const paragraph = node.children.find((child) => child.type === 'paragraph')
    const link = paragraph?.type === 'paragraph'
      ? paragraph.children.find((child) => child.type === 'link')
      : undefined
    if (link?.type !== 'link') return

    node.attributes = { ...node.attributes, href: node.attributes?.href ?? link.url }
    node.children = paragraph?.type === 'paragraph'
      ? [{ ...paragraph, children: link.children }]
      : []
  })
}

const urlProperties = new Set(['href', 'src', 'xlinkhref', 'action', 'formaction', 'poster', 'link', 'cover', 'data'])

function isJavascriptUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false
  // Browsers ignore control characters and whitespace inside the scheme.
  // eslint-disable-next-line no-control-regex
  return /^javascript:/i.test(value.replace(/[\u0000-\u0020]/g, ''))
}

function removeUnsafeMarkup(parent: Parent): void {
  parent.children = parent.children.filter((node) => {
    if (node.type === 'element') {
      if (node.tagName.toLowerCase() === 'script') return false

      for (const property of Object.keys(node.properties)) {
        const lower = property.toLowerCase()
        if (lower.startsWith('on')) delete node.properties[property]
        else if (urlProperties.has(lower) && isJavascriptUrl(node.properties[property])) delete node.properties[property]
      }
    }

    if ('children' in node) removeUnsafeMarkup(node)
    return true
  })
}

const rehypeStripUnsafe = () => (tree: Root) => removeUnsafeMarkup(tree)

/** Turns Telegram-style ||spoilers|| into a safe React component in Markdown text. */
const remarkSpoilers: Plugin<[], MdastRoot> = () => (tree) => {
  visit(tree, 'textDirective', (node, index, parent) => {
    if (index === undefined || !parent || !('children' in parent) || !Array.isArray(parent.children)) return
    const before = parent.children[index - 1]
    const after = parent.children[index + 1]
    if (
      before?.type !== 'text' ||
      after?.type !== 'text' ||
      !before.value.endsWith('{متن انیمیشن') ||
      !after.value.startsWith('}')
    ) return
    before.value += `:${node.name}${after.value}`
    if (before.position && after.position) before.position.end = after.position.end
    parent.children.splice(index, 2)
    return index - 1
  })

  visit(tree, 'text', (node, index, parent) => {
    if (
      index === undefined ||
      !parent ||
      !('children' in parent) ||
      !Array.isArray(parent.children)
    ) {
      return
    }

    const value = node.value
    const pattern = /\|\|([^|\n]+)\|\|(?:\{متن انیمیشن:([^}]*)\})?/g

    if (!pattern.test(value)) return
    pattern.lastIndex = 0

    const replacement: PhrasingContent[] = []
    let cursor = 0

    for (const match of value.matchAll(pattern)) {
      const start = match.index ?? 0

      if (start > cursor) {
        replacement.push({
          type: 'text',
          value: value.slice(cursor, start),
        })
      }

      const hasAnimationDirective =
        match[0].includes('{متن انیمیشن:')

      const customAnimationText = match[2]?.trim() ?? ''

      replacement.push({
        type: 'emphasis',
        data: {
          hName: 'mdx-spoiler',
          hProperties: {
            hasAnimationDirective,
            animationText: customAnimationText,
          },
        },
        children: [{ type: 'text', value: match[1] ?? '' }],
      })

      cursor = start + match[0].length
    }

    if (cursor < value.length) {
      replacement.push({
        type: 'text',
        value: value.slice(cursor),
      })
    }

    parent.children.splice(index, 1, ...replacement)
    return index + replacement.length - 1
  })
}


/**
 * ((text))(سایز: …، قرارگیری: …) → small raised/lowered text, and an emoji (bare, or in braces) → its sticker.
 * Only text nodes are scanned, so code is never touched; an unregistered emoji or {name} stays text.
 */
const remarkInlineExtras: Plugin<[], MdastRoot> = () => (tree) => {
  visit(tree, 'text', (node, index, parent) => {
    if (index === undefined || !parent || !('children' in parent) || !Array.isArray(parent.children)) return

    const segments = splitInline(node.value, isEmoji)
    if (segments.length === 1 && segments[0].type === 'text') return

    const replacement: PhrasingContent[] = segments.map((segment): PhrasingContent => {
      if (segment.type === 'text') return { type: 'text', value: segment.value }
      if (segment.type === 'mini') {
        return {
          type: 'emphasis',
          data: { hName: 'mdx-mini', hProperties: { miniSize: segment.size, miniPlacement: segment.placement } },
          children: [{ type: 'text', value: segment.text }],
        }
      }
      return {
        type: 'emphasis',
        data: { hName: 'mdx-emoji', hProperties: {
            emojiName: segment.name,
            emojiFile: emojiFile(segment.name) ?? '',
            ...(segment.literal ? { emojiLiteral: segment.literal } : {}),
          },
        },
        children: [],
      }
    })

    parent.children.splice(index, 1, ...replacement)
    return index + replacement.length
  })
}

/**
 * Replaces short honorific markers in ordinary Markdown text with SVG-backed
 * inline nodes. Code, inline code, and fenced code are not text nodes, so they
 * are intentionally left untouched.
 */

const honorificPattern = new RegExp(
  `\\(\\s*(${Object.keys(honorifics).sort((a, b) => b.length - a.length).map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\s*\\)`,
  'g',
)

const remarkHonorifics: Plugin<[], MdastRoot> = () => (tree) => {
  visit(tree, 'text', (node, index, parent) => {
    if (
      index === undefined ||
      !parent ||
      !('children' in parent) ||
      !Array.isArray(parent.children)
    ) return

    honorificPattern.lastIndex = 0
    if (!honorificPattern.test(node.value)) return
    honorificPattern.lastIndex = 0

    const replacement: PhrasingContent[] = []
    let cursor = 0

    for (const match of node.value.matchAll(honorificPattern)) {
      const start = match.index ?? 0
      if (start > cursor) {
        replacement.push({ type: 'text', value: node.value.slice(cursor, start) })
      }

      const key = (match[1] ?? '').trim()
      const honorific = honorifics[key]
      if (honorific) {
        replacement.push({
          type: 'emphasis',
          data: {
            hName: 'mdx-honorific',
            hProperties: {
              file: honorific.file,
              label: honorific.label,
              width: honorific.width,
              height: honorific.height,
              verticalAlign: honorific.verticalAlign,
            },
          },
          children: [],
        })
      } else {
        replacement.push({ type: 'text', value: match[0] })
      }
      cursor = start + match[0].length
    }

    if (cursor < node.value.length) {
      replacement.push({ type: 'text', value: node.value.slice(cursor) })
    }

    parent.children.splice(index, 1, ...replacement)
    return index + replacement.length - 1
  })
}

/**
 * A quote whose first line is the ITEMS_MARKER comment (see quotes.ts) holds several quotes in one box:
 * the comment is removed and the blockquote gets `data-quote-items`, so every paragraph gets its own icons.
 */
export const remarkQuoteItems: Plugin<[], MdastRoot> = () => (tree) => {
  visit(tree, 'blockquote', (node) => {
    const first = node.children[0]
    if (first?.type !== 'html' || first.value.trim() !== ITEMS_MARKER) return
    node.children.shift()
    node.data = { ...node.data, hProperties: { ...node.data?.hProperties, dataQuoteItems: 'true' } }
  })
}

/**
 * A `>$` quote (see quotes.ts) is written as the LONG_MARKER comment followed by its paragraph: the comment is
 * removed and the paragraph gets `data-long`, so the renderer shows only its first lines until it is clicked.
 */
export const remarkQuoteLong: Plugin<[], MdastRoot> = () => (tree) => {
  visit(tree, 'blockquote', (node) => {
    const children = node.children
    for (let index = children.length - 2; index >= 0; index -= 1) {
      const marker = children[index]
      const paragraph = children[index + 1]
      if (marker.type !== 'html' || marker.value.trim() !== LONG_MARKER || paragraph.type !== 'paragraph') continue
      paragraph.data = { ...paragraph.data, hProperties: { ...paragraph.data?.hProperties, dataLong: 'true' } }
      children.splice(index, 1)
    }
  })
}

/** سوال۱: (...) / جواب۱: (...) lines inside accordion items become chat bubbles (see ./chat.ts). */
const remarkChat: Plugin<[], MdastRoot> = () => (tree) => transformChatMessages(tree as unknown as Parameters<typeof transformChatMessages>[0])

export function createMarkdownProcessor(components: MarkdownComponents) {
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkDirective)
    .use(remarkSpoilers)
    .use(remarkDividers)
    .use(remarkQuoteItems)
    .use(remarkQuoteLong)
    .use(remarkChat)
    .use(remarkInlineExtras)
    .use(remarkHonorifics)
    .use(remarkClosingHeadings)
    .use(remarkHeadingLevels)
    .use(remarkComponents)
    .use(remarkSourceOffsets)
    .use(remarkBlockSelect)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeSlug)
    .use(rehypeStripUnsafe)
    .use(rehypeReact, { Fragment, jsx, jsxs, components })
}

export type { MarkdownComponents }