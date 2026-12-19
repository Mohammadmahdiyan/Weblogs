import { Fragment, memo, useEffect, useMemo, useRef, useState, type ClipboardEvent, type FocusEvent, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDown, ArrowUp, Bold, Copy, GripVertical, Italic, MessageSquareQuote, Pencil, Plus, Search, Strikethrough, Trash2, X } from 'lucide-react'
import { toast } from 'react-toastify'
import { splitIntoBlocks, type MarkdownBlock } from '../../lib/editorBlocks'
import { escapePlainTextForMarkdown } from '../../lib/editorDoc'
import { EDITOR_ELEMENTS, GROUP_LABELS, applyAction, replaceRange, type Edit, type EditorElement, type GroupId } from '../../lib/editorElements'
import { honorifics, normalizeHonorificSearchText } from '../../lib/honorifics'
import { MarkdownRenderer } from '../MarkdownRenderer'
import { ElementDialog, type ArticleOption, type StickerRegistration } from './ElementDialog'
import { Button, IconButton, Modal } from './ui'
import { normalizeDoubleClickSelection } from './textSelection'
import { sourceRangeForRenderedText } from '../../lib/editorDoc'
import { EditorSelectionToolbar, type SelectionPopover } from './EditorSelectionToolbar'
import { controlClassName } from './ui.styles'

const GROUPS = Object.keys(GROUP_LABELS) as GroupId[]

const RenderedBlock = memo(function RenderedBlock({ markdown }: { markdown: string; frozen: boolean }) {
  return markdown.trim() ? <MarkdownRenderer markdown={markdown} /> : null
}, (previous, next) => {
  // contenteditable mutates its DOM directly; never let React reconcile that subtree while it has focus.
  if (previous.frozen && next.frozen) return true
  return previous.markdown === next.markdown && previous.frozen === next.frozen
})

function serializeEditableNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/\u200b/g, '')
  if (!(node instanceof HTMLElement)) return ''
  const inner = [...node.childNodes].map(serializeEditableNode).join('')
  const tag = node.tagName.toLowerCase()
  if (tag === 'span' && node.dataset.pastedPlain === 'true') return escapePlainTextForMarkdown(inner)
  if (tag === 'span' && node.getAttribute('style')) {
    let styled = inner
    const weight = Number.parseInt(node.style.fontWeight, 10)
    if (node.style.fontWeight === 'bold' || weight >= 600) styled = `<strong>${styled}</strong>`
    if (node.style.fontStyle === 'italic') styled = `<em>${styled}</em>`
    const decoration = `${node.style.textDecoration} ${node.style.textDecorationLine}`
    if (decoration.includes('line-through')) styled = `<del>${styled}</del>`
    if (decoration.includes('underline')) styled = `<u>${styled}</u>`
    return styled
  }
  if (tag === 'strong' || tag === 'b') return `<strong>${inner}</strong>`
  if (tag === 'em' || tag === 'i') return `<em>${inner}</em>`
  if (tag === 's' || tag === 'del' || tag === 'strike') return `<del>${inner}</del>`
  if (tag === 'u') return `<u>${inner}</u>`
  if (tag === 'code') return `\`${inner}\``
  if (tag === 'a') return `[${inner}](${node.getAttribute('href') ?? ''})`
  if (tag === 'br') return '  \n'
  if (tag === 'img') return `![${node.getAttribute('alt') ?? ''}](${node.getAttribute('src') ?? ''})`
  if (tag === 'hr') return '\n---\n'
  if (tag === 'blockquote') return inner.trim().split('\n').map((line) => `> ${line}`).join('\n')
  if (/^h[1-6]$/.test(tag)) return `${'#'.repeat(Number(tag[1]))} ${inner.trim()}\n\n`
  if (tag === 'li') return `- ${inner.trim()}\n`
  if (tag === 'p' || tag === 'div' || tag === 'ul' || tag === 'ol') return `${inner.trim()}\n\n`
  return inner
}

function serializeEditableHtml(element: HTMLElement): string {
  return [...element.childNodes].map(serializeEditableNode).join('').replace(/\n{3,}/g, '\n\n').trim()
}

function readAccordionItem(markdown: string): { title: string; body: string; openLine: number; closeLine: number; lines: string[] } | null {
  const lines = markdown.split('\n')
  const openLine = lines.findIndex((line) => /^\s*:{3,}item(?:\{|\s|$)/.test(line))
  if (openLine < 0) return null
  const closeLine = lines.findIndex((line, index) => index > openLine && /^\s*:{3,}\s*$/.test(line))
  if (closeLine < 0) return null
  const title = /title\s*=\s*(["'])(.*?)\1/.exec(lines[openLine])?.[2] ?? ''
  return { title, body: lines.slice(openLine + 1, closeLine).join('\n'), openLine, closeLine, lines }
}

function escapeDirectiveAttribute(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ')
}

function resizeTextarea(textarea: HTMLTextAreaElement | null) {
  if (!textarea) return
  textarea.style.height = 'auto'
  textarea.style.height = `${Math.max(textarea.scrollHeight, 48)}px`
}

/**
 * Preview-first block editor: each source block is rendered with the site renderer and edited independently.
 */
export function MarkdownEditor({
  value,
  onChange,
  previewValue,
  fullMarkdown,
  codeFiles,
  articles,
  registerFile,
  registerSticker,
  replaceSticker,
  unregisterSticker,
}: {
  value: string
  onChange: (value: string) => void
  previewValue: string
  fullMarkdown: string
  codeFiles?: readonly { label: string; markdown: string }[]
  articles: readonly ArticleOption[]
  registerFile: (file: File) => string
  registerSticker: (key: string, file: File) => StickerRegistration
  replaceSticker: (oldKey: string, key: string, file: File) => StickerRegistration
  unregisterSticker: (key: string) => void
}) {
  const [group, setGroup] = useState<GroupId>('text')
  const [activeBlock, setActiveBlock] = useState<number | null>(null)
  const [activeSelection, setActiveSelection] = useState<[number, number]>([0, 0])
  const selectionRevision = 0
  const [dialog, setDialog] = useState<{ element: EditorElement; start: number; end: number; initialValues?: Record<string, string> } | null>(null)
  const [codeOpen, setCodeOpen] = useState(false)
  const [accordionDraft, setAccordionDraft] = useState<{ blockIndex: number; title: string; body: string } | null>(null)
  const [codeCopied, setCodeCopied] = useState(false)
  const [selectedCode, setSelectedCode] = useState(0)
  const [hoveredBlock, setHoveredBlock] = useState<number | null>(null)
  const [requestedPopover, setRequestedPopover] = useState<SelectionPopover>(null)
  const [honorificOpen, setHonorificOpen] = useState(false)
  const [honorificSearch, setHonorificSearch] = useState('')
  const [honorificPosition, setHonorificPosition] = useState<{ left: number; top: number } | null>(null)
  const honorificContext = useRef<{ blockIndex: number | null; selection: [number, number] }>({ blockIndex: null, selection: [0, 0] })
  const [toolbarTextarea, setToolbarTextarea] = useState<HTMLTextAreaElement | null>(null)
  const [previewSelection, setPreviewSelection] = useState<{ index: number; start: number; end: number; left: number; top: number } | null>(null)
  const editorRef = useRef<HTMLDivElement>(null)
  const blockRefs = useRef(new Map<number, HTMLTextAreaElement>())
  const editableRefs = useRef(new Map<number, HTMLDivElement>())

  const blocks = useMemo(() => splitIntoBlocks(value), [value])
  const renderedBlocks = useMemo(() => splitIntoBlocks(previewValue), [previewValue])
  useEffect(() => {
    if (!honorificOpen) return
    const closeOnOutside = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (target.closest('[data-honorific-picker], [data-editor-element-id="honorific"]')) return
      setHonorificOpen(false)
    }
    const closeOnViewportChange = (event: Event) => {
      if (event.type === 'scroll' && event.target instanceof Element && event.target.closest('[data-honorific-picker]')) return
      setHonorificOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutside, true)
    window.addEventListener('resize', closeOnViewportChange)
    window.addEventListener('scroll', closeOnViewportChange, true)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside, true)
      window.removeEventListener('resize', closeOnViewportChange)
      window.removeEventListener('scroll', closeOnViewportChange, true)
    }
  }, [honorificOpen])
  useEffect(() => {
    if (value.length === 0 && blocks.length === 1) {
      requestAnimationFrame(() => {
        setActiveBlock(0)
        const textarea = blockRefs.current.get(0)
        textarea?.focus()
        if (textarea) textarea.setSelectionRange(0, 0)
      })
    }
  }, [value, blocks.length])
  const visible = useMemo(() => EDITOR_ELEMENTS.filter((element) => element.group === group), [group])
  const honorificOptions = useMemo(() => {
    const groups = new Map<string, { key: string; aliases: string[]; label: string; file: string }>()
    for (const [key, config] of Object.entries(honorifics)) {
      const signature = `${config.file}\u0000${config.label}`
      const current = groups.get(signature)
      if (current) {
        current.aliases.push(key)
        if (key.length < current.key.length) current.key = key
      } else {
        groups.set(signature, { key, aliases: [key], label: config.label, file: config.file })
      }
    }
    const query = normalizeHonorificSearchText(honorificSearch)
    return [...groups.values()].filter((item) => normalizeHonorificSearchText(`${item.aliases.join(' ')} ${item.label}`).includes(query))
  }, [honorificSearch])

  const getRange = (): [number, number] => activeSelection

  function capturePreviewSelection(index: number) {
    const selection = window.getSelection()
    if (!selection?.anchorNode || !editorRef.current?.contains(selection.anchorNode)) {
      setPreviewSelection(null)
      return
    }
    const block = blocks[index]
    if (!block) return
    const selected = selection.toString()
    if (!selected.trim()) {
      const editor = editableRefs.current.get(index)
      if (editor) {
        const prefixRange = document.createRange()
        prefixRange.selectNodeContents(editor)
        prefixRange.setEnd(selection.anchorNode, selection.anchorOffset)
        const prefix = prefixRange.toString()
        const mappedPrefix = prefix ? sourceRangeForRenderedText(block.text, prefix) : null
        const caret = mappedPrefix?.[1] ?? 0
        setActiveSelection([block.start + caret, block.start + caret])
      }
      setPreviewSelection(null)
      return
    }
    const mapped = sourceRangeForRenderedText(block.text, selected)
    if (mapped) setActiveSelection([block.start + mapped[0], block.start + mapped[1]])
    const rect = selection.getRangeAt(0).getBoundingClientRect()
    setPreviewSelection({ index, start: mapped?.[0] ?? 0, end: mapped?.[1] ?? 0, left: Math.min(Math.max(rect.left, 8), window.innerWidth - 160), top: Math.max(8, rect.top - 52) })
  }

  function formatPreviewSelection(kind: 'bold' | 'italic' | 'strike' | 'quote') {
    if (!previewSelection || !window.getSelection()?.toString().trim()) return
    const selection = window.getSelection()
    if (!selection?.anchorNode || !editorRef.current?.contains(selection.anchorNode)) return
    if (kind === 'quote') {
      const anchor = selection.anchorNode instanceof Element ? selection.anchorNode : selection.anchorNode.parentElement
      const quoted = anchor?.closest('blockquote')
      document.execCommand('formatBlock', false, quoted ? 'p' : 'blockquote')
    } else {
      const command = kind === 'bold' ? 'bold' : kind === 'italic' ? 'italic' : 'strikeThrough'
      document.execCommand(command)
    }
    const editable = selection.anchorNode instanceof Element
      ? selection.anchorNode.closest<HTMLElement>('[contenteditable="true"]')
      : selection.anchorNode.parentElement?.closest<HTMLElement>('[contenteditable="true"]')
    if (editable) updateBlock(previewSelection.index, serializeEditableHtml(editable))
    setPreviewSelection(null)
  }

  function beginEdit(index: number) {
    setActiveBlock(index)
    requestAnimationFrame(() => {
      const textarea = blockRefs.current.get(index)
      setToolbarTextarea(textarea ?? null)
      textarea?.focus()
      resizeTextarea(textarea ?? null)
      textarea?.setSelectionRange(textarea.value.length, textarea.value.length)
      const start = blocks[index]?.start ?? value.length
      const position = textarea?.value.length ?? 0
      setActiveSelection([start + position, start + position])
    })
  }

  function handleEditablePaste(index: number, event: ClipboardEvent<HTMLDivElement>) {
    event.preventDefault()
    const text = event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')
    if (!text) return
    const editor = event.currentTarget
    const selection = window.getSelection()
    if (!selection?.rangeCount) return
    const range = selection.getRangeAt(0)
    if (!editor.contains(range.commonAncestorContainer)) return
    range.deleteContents()
    const fragment = document.createDocumentFragment()
    const lines = text.split('\n')
    let lastSpan: HTMLSpanElement | null = null
    lines.forEach((line, index) => {
      const span = document.createElement('span')
      span.dataset.pastedPlain = 'true'
      span.textContent = line
      fragment.append(span)
      lastSpan = span
      if (index < lines.length - 1) fragment.append(document.createElement('br'))
    })
    range.insertNode(fragment)
    const nextRange = document.createRange()
    if (lastSpan) {
      nextRange.selectNodeContents(lastSpan)
      nextRange.collapse(false)
    } else {
      nextRange.selectNodeContents(editor)
      nextRange.collapse(false)
    }
    selection.removeAllRanges()
    selection.addRange(nextRange)
    updateBlock(index, serializeEditableHtml(editor))
  }

  function handleEditableKeyDown(index: number, event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    const editor = event.currentTarget
    const block = blocks[index]
    if (!block) return
    const paragraph = !event.shiftKey
    const inserted = document.execCommand(paragraph ? 'insertParagraph' : 'insertLineBreak')
    if (!inserted) {
      const selection = window.getSelection()
      if (selection?.rangeCount) {
        const range = selection.getRangeAt(0)
        range.deleteContents()
        if (paragraph) {
          const paragraphNode = document.createElement('div')
          const lineBreak = document.createElement('br')
          paragraphNode.append(lineBreak)
          range.insertNode(paragraphNode)
          range.setStart(paragraphNode, 0)
        } else {
          const lineBreak = document.createElement('br')
          range.insertNode(lineBreak)
          range.setStartAfter(lineBreak)
        }
        range.collapse(true)
        selection.removeAllRanges()
        selection.addRange(range)
      }
    }
    const updatedBlock = serializeEditableHtml(editor)
    const nextValue = value.slice(0, block.start) + updatedBlock + value.slice(block.end)
    onChange(nextValue)
    if (paragraph) {
      const nextBlocks = splitIntoBlocks(nextValue)
      if (nextBlocks.length > index + 1) {
        requestAnimationFrame(() => {
          const nextEditor = editableRefs.current.get(index + 1)
          if (!nextEditor) return
          nextEditor.focus()
          const range = document.createRange()
          range.selectNodeContents(nextEditor)
          range.collapse(true)
          const selection = window.getSelection()
          selection?.removeAllRanges()
          selection?.addRange(range)
        })
      }
    }
  }

  function updateBlock(index: number, text: string) {
    const block = blocks[index]
    if (!block) return
    const nextValue = value.slice(0, block.start) + text + value.slice(block.end)
    const nextBlocks = splitIntoBlocks(nextValue)
    onChange(nextValue)
    if (nextBlocks.length > blocks.length && nextBlocks[index + 1]) {
      requestAnimationFrame(() => {
        const nextEditor = editableRefs.current.get(index + 1)
        if (!nextEditor) return
        nextEditor.focus()
        const range = document.createRange()
        range.selectNodeContents(nextEditor)
        range.collapse(false)
        const selection = window.getSelection()
        selection?.removeAllRanges()
        selection?.addRange(range)
      })
    }
    const selectionStart = blockRefs.current.get(index)?.selectionStart ?? text.length
    requestAnimationFrame(() => {
      const textarea = blockRefs.current.get(index)
      resizeTextarea(textarea ?? null)
      if (textarea) {
        textarea.setSelectionRange(selectionStart, selectionStart)
        const nextBlock = splitIntoBlocks(value.slice(0, block.start) + text + value.slice(block.end))[index]
        const start = nextBlock?.start ?? block.start
        setActiveSelection([start + textarea.selectionStart, start + textarea.selectionEnd])
      }
    })
  }

  function addEmptyElementAt(offset: number) {
    const before = value.slice(0, offset)
    const after = value.slice(offset)
    const separatorBefore = before && !before.endsWith('\n') ? '\n\n' : ''
    const separatorAfter = after && !/^[\r\n]/.test(after) ? '\n\n' : ''
    const marker = '\u200b'
    const nextValue = `${before}${separatorBefore}${marker}${separatorAfter}${after}`
    onChange(nextValue)
    const nextBlocks = splitIntoBlocks(nextValue)
    const nextIndex = nextBlocks.findIndex((item) => item.text === marker)
    if (nextIndex < 0) return
    setActiveBlock(nextIndex)
    setActiveSelection([nextBlocks[nextIndex].start, nextBlocks[nextIndex].end])
    requestAnimationFrame(() => {
      const editor = editableRefs.current.get(nextIndex)
      if (!editor) return
      editor.focus()
      const range = document.createRange()
      range.selectNodeContents(editor)
      range.collapse(true)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
    })
  }

  function addParagraphAfterBlock(index: number) {
    const block = blocks[index]
    if (block) addEmptyElementAt(block.end)
  }

  function addParagraphBeforeBlock(index: number) {
    const block = blocks[index]
    if (block) addEmptyElementAt(block.start)
  }

  function insertTextAfter(index: number, text: string) {
    const block = value ? blocks[index] : undefined
    const insertion = block?.end ?? value.length
    const before = value.slice(0, insertion)
    const after = value.slice(insertion)
    const paragraphSeparator = value.includes('\r\n') ? '\r\n\r\n' : '\n\n'
    const separatorBefore = before && !before.endsWith('\n') ? paragraphSeparator : ''
    const separatorAfter = after && !/^[\r\n]/.test(after) ? paragraphSeparator : ''
    const nextValue = `${before}${separatorBefore}${text}${separatorAfter}${after}`
    onChange(nextValue)
    const nextIndex = block ? index + 1 : 0
    setActiveBlock(nextIndex)
    requestAnimationFrame(() => {
      const textarea = blockRefs.current.get(nextIndex)
      setToolbarTextarea(textarea ?? null)
      textarea?.focus()
      if (textarea) {
        resizeTextarea(textarea)
        const position = textarea.value.length
        textarea.setSelectionRange(position, position)
        const start = splitIntoBlocks(nextValue)[nextIndex]?.start ?? insertion
        setActiveSelection([start + position, start + position])
      }
    })
  }

  function deleteBlock(index: number) {
    const block = blocks[index]
    if (!block) return
    const from = index === 0 ? block.start : blocks[index - 1].end
    const to = index === 0 ? (blocks[index + 1]?.start ?? block.end) : block.end
    onChange(value.slice(0, from) + value.slice(to))
    setActiveBlock(null)
  }

  function reorderBlock(index: number, direction: -1 | 1) {
    const targetIndex = index + direction
    const block = blocks[index]
    const target = blocks[targetIndex]
    if (!block || !target) return
    const pieces = blocks.map((item) => item.text)
    ;[pieces[index], pieces[targetIndex]] = [pieces[targetIndex], pieces[index]]
    const separators = blocks.slice(0, -1).map((item, separatorIndex) =>
      value.slice(item.end, blocks[separatorIndex + 1].start),
    )
    const trailing = value.slice(blocks[blocks.length - 1].end)
    const next = pieces.reduce((text, piece, pieceIndex) => text + piece + (separators[pieceIndex] ?? ''), '') + trailing
    onChange(next)
  }

  function commit(edit: Edit, start: number, index: number) {
    if (document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable) document.activeElement.blur()
    onChange(edit.value)
    const nextBlocks = splitIntoBlocks(edit.value)
    const newStart = nextBlocks[index]?.start ?? start
    setActiveSelection([newStart + edit.start, newStart + edit.end])
    setActiveBlock(null)
    setToolbarTextarea(null)
  }

  function run(element: EditorElement) {
    const [start, end] = getRange()
    const active = activeBlock
    const block = active === null ? undefined : blocks[active]
    const blockText = block?.text ?? ''
    const localStart = block ? Math.max(0, start - block.start) : 0
    const localEnd = block ? Math.min(block.text.length, Math.max(0, end - block.start)) : 0

    if (element.action.type === 'dialog') {
      setDialog({ element, start, end })
      return
    }

    if (element.group === 'text') {
      if (element.action.type === 'wrap' && localStart === localEnd) return
      const edit = applyAction(element.action, blockText, localStart, localEnd)
      if (block && active !== null) {
        commit(replaceRange(value, block.start, block.end, edit.value, [edit.start, edit.end]), block.start, active)
      } else {
        insertTextAfter(blocks.length - 1, edit.value)
      }
      return
    }
    const edit = applyAction(element.action, '', 0, 0)
    insertTextAfter(active ?? blocks.length - 1, edit.value.replace(/^\r?\n+|\r?\n+$/g, ''))
  }

  function toggleHonorificPicker() {
    if (honorificOpen) {
      setHonorificOpen(false)
      return
    }
    const anchor = editorRef.current?.querySelector<HTMLElement>('[data-editor-element-id="honorific"]')
    if (!anchor) return
    const rect = anchor.getBoundingClientRect()
    const width = Math.min(384, window.innerWidth - 24)
    const menuHeight = Math.min(window.innerHeight * 0.7, 448)
    const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12))
    const top = rect.bottom + menuHeight + 12 <= window.innerHeight ? rect.bottom + 8 : Math.max(12, rect.top - menuHeight - 8)
    honorificContext.current = { blockIndex: activeBlock, selection: activeSelection }
    setHonorificPosition({ left, top })
    setHonorificSearch('')
    setHonorificOpen(true)
  }

  function handleElementClick(element: EditorElement) {
    const selectedText = window.getSelection()?.toString().trim() ?? ''
    if (element.group === 'text' && selectedText && element.action.type === 'wrap') {
      const command = element.id === 'bold' ? 'bold' : element.id === 'italic' ? 'italic' : element.id === 'strike' ? 'strikeThrough' : null
      const selection = window.getSelection()
      if (command && selection?.anchorNode && editorRef.current?.contains(selection.anchorNode)) {
        document.execCommand(command)
        const editor = selection.anchorNode instanceof Element
          ? selection.anchorNode.closest<HTMLElement>('[contenteditable="true"]')
          : selection.anchorNode.parentElement?.closest<HTMLElement>('[contenteditable="true"]')
        const editorIndex = [...editableRefs.current].find(([, element]) => element === editor)?.[0]
        if (editor && editorIndex !== undefined) updateBlock(editorIndex, serializeEditableHtml(editor))
        setPreviewSelection(null)
        return
      }
    }
    if (element.group === 'heading' && activeBlock !== null) {
      const editable = editableRefs.current.get(activeBlock)
      const block = blocks[activeBlock]
      if (editable && block) {
        editable.focus()
        const before = editable.innerHTML
        document.execCommand('formatBlock', false, `<${element.id}>`)
        if (editable.innerHTML !== before) {
          updateBlock(activeBlock, serializeEditableHtml(editable))
          return
        }
        if (element.action.type === 'dialog') return
        const localStart = Math.max(0, activeSelection[0] - block.start)
        const localEnd = Math.max(localStart, activeSelection[1] - block.start)
        const headingEdit = applyAction(element.action, block.text, localStart, localEnd)
        const headingText = block.text.trim() ? headingEdit.value : `${element.action.type === 'prefix' ? element.action.prefix(0) : '## '}\u200b`
        const nextValue = value.slice(0, block.start) + headingText + value.slice(block.end)
        editable.blur()
        onChange(nextValue)
        setActiveBlock(null)
        requestAnimationFrame(() => {
          const nextEditor = editableRefs.current.get(activeBlock)
          if (!nextEditor) return
          nextEditor.focus()
          const range = document.createRange()
          range.selectNodeContents(nextEditor)
          range.collapse(false)
          const currentSelection = window.getSelection()
          currentSelection?.removeAllRanges()
          currentSelection?.addRange(range)
        })
        return
      }
    }
    if (element.id === 'spoiler') {
      if (activeBlock === null && blocks.length) beginEdit(0)
      setRequestedPopover('spoiler')
      setHonorificOpen(false)
      return
    }
    if (element.id === 'honorific') {
      toggleHonorificPicker()
      setRequestedPopover(null)
      return
    }
    run(element)
  }

  function insertHonorific(key: string) {
    const text = `(${key})`
    const { blockIndex, selection } = honorificContext.current
    const index = blockIndex
    const block = index === null ? undefined : blocks[index]
    if (block && index !== null) {
      const start = Math.max(0, selection[0] - block.start)
      const end = Math.max(start, selection[1] - block.start)
      const edit = replaceRange(block.text, start, end, text)
      commit(replaceRange(value, block.start, block.end, edit.value, [edit.start, edit.start]), block.start, index)
    } else {
      insertTextAfter(blocks.length - 1, text)
    }
    setHonorificOpen(false)
  }

  const toolbarBlock = activeBlock === null ? undefined : blocks[activeBlock]
  const toolbarSelection: [number, number] = toolbarBlock
    ? [Math.max(0, activeSelection[0] - toolbarBlock.start), Math.max(0, activeSelection[1] - toolbarBlock.start)]
    : [0, 0]

  function applyToolbarEdit(edit: Edit) {
    if (activeBlock === null || !toolbarBlock) return
    commit(replaceRange(value, toolbarBlock.start, toolbarBlock.end, edit.value, [edit.start, edit.end]), toolbarBlock.start, activeBlock)
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(codeFiles?.[selectedCode]?.markdown ?? fullMarkdown)
      setCodeCopied(true)
      toast.success('کد متن مقاله کپی شد.')
      window.setTimeout(() => setCodeCopied(false), 1500)
    } catch {
      setCodeCopied(false)
      toast.error('کپی نشد؛ متن را از کادر انتخاب و کپی کنید.')
    }
  }

  function handleEditorBlur(event: FocusEvent<HTMLDivElement>) {
    const relatedTarget = event.relatedTarget
    if (relatedTarget instanceof HTMLElement && relatedTarget.closest('[data-editor-selection-toolbar]')) return
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setActiveBlock(null)
        setToolbarTextarea(null)
    }
  }

  return (
    <div ref={editorRef} className="grid min-w-0 max-w-full gap-3" onBlur={handleEditorBlur}>
      <div className="sticky top-2 z-50 grid min-w-0 max-w-full gap-2 rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface)]/95 p-2 shadow-[var(--shadow-card)] backdrop-blur">
        <div role="tablist" aria-label="گروه دکمه‌ها" className="flex min-w-0 flex-wrap gap-1">
          {GROUPS.map((id) => (
            <Button key={id} type="button" variant={group === id ? 'secondary' : 'ghost'} size="sm" role="tab" aria-selected={group === id} onMouseDown={(event) => event.preventDefault()} onClick={() => setGroup(id)} className="min-h-10">
              {GROUP_LABELS[id]}
            </Button>
          ))}
          <Button type="button" variant="secondary" size="sm" onClick={() => setCodeOpen(true)} className="ms-auto">نمایش کد</Button>
        </div>
        <div className="flex min-w-0 flex-wrap gap-1.5 [&>button]:max-w-full [&>button]:whitespace-normal [&>button]:[overflow-wrap:anywhere]" role="toolbar" aria-label={GROUP_LABELS[group]}>
          {visible.map((element) => (
            <Button key={element.id} data-editor-element-id={element.id} type="button" size="sm" onMouseDown={(event) => event.preventDefault()} onClick={() => handleElementClick(element)} title={element.hint}>
              {element.label}
            </Button>
          ))}
        </div>
      </div>

      <div className="blog-scope min-w-0 max-w-full overflow-x-hidden rounded-[var(--radius-card)] border border-[var(--border-light)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)] sm:p-6">
        {value.length === 0 && (
          <p className="m-0 mb-3 rounded-[var(--radius-md)] bg-[var(--surface-alt)] p-4 text-sm text-[var(--text-secondary)]">
            متن مقاله را همین‌جا بنویسید؛ با Enter یک پاراگراف تازه بسازید.
          </p>
        )}
        <div className="article-lang grid gap-2" dir="rtl">
          {blocks.map((block: MarkdownBlock, index) => {
            const hasStructuralDirectives = /(^|\n)\s*:::/m.test(block.text)
            return (
              <Fragment key={`${block.start}-${index}`}>
                <div className="group relative">
                  {block.text === '\u200b' ? (
                    <div
                      ref={(element) => {
                        if (element) editableRefs.current.set(index, element)
                        else editableRefs.current.delete(index)
                      }}
                      contentEditable
                      suppressContentEditableWarning
                      role="textbox"
                      aria-label="المان تازه زیر آکاردئون"
                      aria-multiline="true"
                      data-placeholder="برای نوشتن یا افزودن المان اینجا تایپ کنید."
                      onInput={(event) => updateBlock(index, serializeEditableHtml(event.currentTarget))}
                      onPaste={(event) => handleEditablePaste(index, event)}
                      onKeyDown={(event) => handleEditableKeyDown(index, event)}
                      onFocus={() => { setActiveBlock(index); setToolbarTextarea(null) }}
                      className="block min-h-12 w-full min-w-0 rounded-[var(--radius-sm)] border border-dashed border-[var(--border-light)] bg-[var(--surface-alt)]/40 p-3 text-start outline-none focus-visible:ring-2 focus-visible:ring-[var(--info)]"
                      dir="auto"
                    />
                  ) : hasStructuralDirectives ? (
                    <div className="min-w-0 rounded-[var(--radius-sm)] border border-[var(--border-light)] bg-[var(--surface)] p-2">
                      <RenderedBlock markdown={renderedBlocks[index]?.text ?? ''} frozen={false} />

                    </div>
                  ) : <div
                    ref={(element) => {
                      if (element) editableRefs.current.set(index, element)
                      else editableRefs.current.delete(index)
                    }}
                    contentEditable
                    suppressContentEditableWarning
                    role="textbox"
                    aria-label={`متن مقاله، بلوک ${index + 1}`}
                    aria-multiline="true"
                    data-placeholder="برای نوشتن اینجا تایپ کنید."
                    onInput={(event) => updateBlock(index, serializeEditableHtml(event.currentTarget))}
                    onPaste={(event) => handleEditablePaste(index, event)}
                    onKeyDown={(event) => handleEditableKeyDown(index, event)}
                    onMouseUp={() => capturePreviewSelection(index)}
                    onFocus={() => { setActiveBlock(index); setToolbarTextarea(null) }}
                    onMouseEnter={() => setHoveredBlock(index)}
                    onMouseLeave={() => setHoveredBlock(null)}
                    className={`block min-h-10 w-full min-w-0 [overflow-wrap:anywhere] rounded-[var(--radius-sm)] border border-transparent bg-transparent p-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-[var(--info)] ${hoveredBlock === index ? 'border-[var(--border-light)] bg-[var(--surface-alt)]/40' : ''}`}
                    dir="auto"
                  >
                    <RenderedBlock markdown={renderedBlocks[index]?.text ?? ''} frozen={activeBlock === index} />
                  </div>}
                  <div className="absolute end-1 top-1 z-10 flex -translate-y-1/2 gap-0.5 rounded-full border border-[var(--border-light)] bg-[var(--surface)] p-0.5 opacity-0 shadow-[var(--shadow-card)] transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                    {readAccordionItem(block.text) && <IconButton label="افزودن المان بالای آکاردئون" className="size-11 min-h-11 p-0" onClick={() => addParagraphBeforeBlock(index)}><ArrowUp aria-hidden="true" className="size-5" /></IconButton>}
                    {readAccordionItem(block.text) && <IconButton label="افزودن المان زیر آکاردئون" className="size-11 min-h-11 p-0" onClick={() => addParagraphAfterBlock(index)}><Plus aria-hidden="true" className="size-5" /></IconButton>}
                    {readAccordionItem(block.text) && <IconButton label="ویرایش عنوان و متن آکاردئون" className="size-11 min-h-11 p-0" onClick={() => {
                      const item = readAccordionItem(block.text)
                      if (item) setAccordionDraft({ blockIndex: index, title: item.title, body: item.body })
                    }}><Pencil aria-hidden="true" className="size-5" /></IconButton>}
                    <span className="hidden items-center text-[var(--text-secondary)] sm:inline-flex" aria-hidden="true"><GripVertical className="size-5" /></span>
                    <IconButton label="حذف بلوک" className="size-11 min-h-11 p-0" onClick={() => deleteBlock(index)}><Trash2 aria-hidden="true" className="size-5" /></IconButton>
                    <IconButton label="انتقال بلوک به بالا" disabled={index === 0} className="size-11 min-h-11 p-0" onClick={() => reorderBlock(index, -1)}><ArrowUp aria-hidden="true" className="size-5" /></IconButton>
                    <IconButton label="انتقال بلوک به پایین" disabled={index === blocks.length - 1} className="size-11 min-h-11 p-0" onClick={() => reorderBlock(index, 1)}><ArrowDown aria-hidden="true" className="size-5" /></IconButton>
                  </div>
                </div>

              </Fragment>
            )
          })}
        </div>
      </div>

      {honorificOpen && honorificPosition && createPortal(
        <div
          role="dialog"
          aria-label="دعا و لقب"
          data-honorific-picker
          style={{ position: 'fixed', left: honorificPosition.left, top: honorificPosition.top, zIndex: 1000 }}
          className="grid max-h-[min(70vh,28rem)] w-[min(24rem,calc(100vw-1.5rem))] grid-rows-[auto_auto_minmax(0,1fr)] gap-2 overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface)] p-3 text-[var(--text)] shadow-[var(--shadow-card)]"
          onKeyDown={(event) => { if (event.key === 'Escape') setHonorificOpen(false) }}
        >
          <div className="flex items-center justify-between gap-2">
            <strong className="text-sm">دعا و لقب</strong>
            <IconButton label="بستن فهرست دعا و لقب" className="size-8 min-h-8" onClick={() => setHonorificOpen(false)}><X aria-hidden="true" className="size-4" /></IconButton>
          </div>
          <label className="relative block">
            <span className="sr-only">جست‌وجو در دعا و لقب</span>
            <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-[var(--text-secondary)]" />
            <input
              autoFocus
              type="search"
              value={honorificSearch}
              onChange={(event) => setHonorificSearch(event.target.value)}
              placeholder="جست‌وجو…"
              className="min-h-10 w-full rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface)] ps-9 pe-3 text-sm text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--info)]"
            />
          </label>
          <div className="grid content-start gap-1 overflow-y-auto" role="listbox" aria-label="همهٔ دعاها و لقب‌ها">
            {honorificOptions.length ? honorificOptions.map((item) => (
              <button
                key={`${item.file}-${item.label}`}
                type="button"
                role="option"
                aria-label={`${item.key} — ${item.label}`}
                onClick={() => insertHonorific(item.key)}
                className="flex min-h-11 items-center gap-3 rounded-[var(--radius-sm)] px-2 text-start text-sm hover:bg-[var(--surface-alt)] focus-visible:outline-2 focus-visible:outline-[var(--info)]"
              >
                <span
                  aria-hidden="true"
                  className="size-8 shrink-0 bg-current"
                  style={{
                    maskImage: `url("${import.meta.env.BASE_URL}honorifics/${item.file}")`,
                    WebkitMaskImage: `url("${import.meta.env.BASE_URL}honorifics/${item.file}")`,
                    maskRepeat: 'no-repeat',
                    WebkitMaskRepeat: 'no-repeat',
                    maskPosition: 'center',
                    WebkitMaskPosition: 'center',
                    maskSize: 'contain',
                    WebkitMaskSize: 'contain',
                  }}
                />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                <span dir="auto" className="shrink-0 rounded bg-[var(--surface-alt)] px-2 py-1 font-mono text-xs">({item.key})</span>
              </button>
            )) : <p className="m-0 p-3 text-sm text-[var(--text-secondary)]">موردی پیدا نشد.</p>}
          </div>
        </div>,
        document.body,
      )}
      {previewSelection && (
        <div className="fixed z-[90] flex gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--surface)] p-1 shadow-[var(--shadow-card)]" style={{ left: previewSelection.left, top: previewSelection.top }} role="toolbar" aria-label="قالب‌بندی متن انتخاب‌شده">
          <IconButton label="پررنگ" className="size-11 min-h-11" onMouseDown={(event) => event.preventDefault()} onClick={() => formatPreviewSelection('bold')}><Bold aria-hidden="true" className="size-6" /></IconButton>
          <IconButton label="کج" className="size-11 min-h-11" onMouseDown={(event) => event.preventDefault()} onClick={() => formatPreviewSelection('italic')}><Italic aria-hidden="true" className="size-6" /></IconButton>
          <IconButton label="خط‌خورده" className="size-11 min-h-11" onMouseDown={(event) => event.preventDefault()} onClick={() => formatPreviewSelection('strike')}><Strikethrough aria-hidden="true" className="size-6" /></IconButton>
          <IconButton label="نقل‌قول" className="size-11 min-h-11" onMouseDown={(event) => event.preventDefault()} onClick={() => formatPreviewSelection('quote')}><MessageSquareQuote aria-hidden="true" className="size-6" /></IconButton>
        </div>
      )}
      <EditorSelectionToolbar
        textarea={toolbarTextarea}
        selection={toolbarSelection}
        selectionRevision={selectionRevision}
        articles={articles}
        onReplace={applyToolbarEdit}
        requestedPopover={requestedPopover}
        onRequestHandled={() => setRequestedPopover(null)}
      />

      {dialog && (
        <ElementDialog
          element={dialog.element}
          initialText={value.slice(dialog.start, dialog.end)}
          initialValues={dialog.initialValues}
          articles={articles}
          registerFile={registerFile}
          registerSticker={registerSticker}
          replaceSticker={replaceSticker}
          unregisterSticker={unregisterSticker}
          onClose={() => setDialog(null)}
          onSubmit={(text) => {
            const active = activeBlock ?? Math.max(0, blocks.findIndex((item) => dialog.start >= item.start && dialog.start <= item.end))
            if (dialog.element.group === 'text' || dialog.element.group === 'link') {
              const edit = replaceRange(value, dialog.start, dialog.end, text)
              onChange(edit.value)
              setActiveBlock(active)
              const nextBlock = splitIntoBlocks(edit.value)[active]
              setActiveSelection([nextBlock?.start ?? dialog.start, nextBlock?.start ?? dialog.start])
            } else {
              insertTextAfter(active, text.replace(/^\r?\n+|\r?\n+$/g, ''))
            }
            setDialog(null)
          }}
        />
      )}

      <Modal title="ویرایش آکاردئون" open={accordionDraft !== null} onClose={() => setAccordionDraft(null)} className="max-w-3xl">
        {accordionDraft && (
          <div className="grid gap-4">
            <label className="grid gap-1 text-sm font-semibold">
              عنوان آکاردئون
              <input value={accordionDraft.title} onChange={(event) => setAccordionDraft({ ...accordionDraft, title: event.target.value })} className={controlClassName} />
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              متن داخل آکاردئون
              <textarea value={accordionDraft.body} onChange={(event) => setAccordionDraft({ ...accordionDraft, body: event.target.value })} rows={12} className={`${controlClassName} resize-y leading-7`} dir="auto" />
              <span className="font-normal text-[var(--text-secondary)]">برای فهرست و تیترها می‌توانی از قالب‌بندی Markdown استفاده کنی.</span>
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setAccordionDraft(null)}>انصراف</Button>
              <Button type="button" onClick={() => {
                const block = blocks[accordionDraft.blockIndex]
                const item = block && readAccordionItem(block.text)
                if (!block || !item) return
                const lines = [...item.lines]
                lines[item.openLine] = lines[item.openLine].replace(/^(\s*:{3,}item)(?:\{([^}]*)\})?/, (_match, directive: string, attributes = '') => {
                  const safeTitle = escapeDirectiveAttribute(accordionDraft.title.trim())
                  const nextAttributes = attributes
                    ? /title\s*=\s*(["']).*?\1/.test(attributes)
                      ? attributes.replace(/title\s*=\s*(["']).*?\1/, `title="${safeTitle}"`)
                      : `${attributes} title="${safeTitle}"`
                    : `title="${safeTitle}"`
                  return `${directive}{${nextAttributes.trim()}}`
                })
                lines.splice(item.openLine + 1, item.closeLine - item.openLine - 1, ...accordionDraft.body.replace(/\r\n?/g, '\n').split('\n'))
                updateBlock(accordionDraft.blockIndex, lines.join('\n'))
                setAccordionDraft(null)
              }}>ذخیره</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal title="نمایش کد" open={codeOpen} onClose={() => setCodeOpen(false)} className="max-w-3xl">
        {codeFiles && codeFiles.length > 1 && (
          <label className="mb-3 grid gap-1 text-sm">
            فایل مورد نمایش
            <select value={selectedCode} onChange={(event) => setSelectedCode(Number(event.target.value))} className={controlClassName}>
              {codeFiles.map((file, index) => <option key={file.label} value={index}>{file.label}</option>)}
            </select>
          </label>
        )}
        <textarea
          aria-label={codeFiles?.[selectedCode]?.label ?? 'کد کامل index.md'}
          readOnly
          value={codeFiles?.[selectedCode]?.markdown ?? fullMarkdown}
          rows={18}
          onDoubleClick={(event) => normalizeDoubleClickSelection(event.currentTarget)}
          className={`${controlClassName} max-h-[60vh] resize-y overflow-auto font-mono text-xs leading-6`}
          dir="ltr"
        />
        <div className="mt-3">
          <Button type="button" icon={<Copy aria-hidden="true" className="size-4" />} onClick={() => void copyCode()}>
            {codeCopied ? 'کپی شد' : 'کپی'}
          </Button>
        </div>
      </Modal>
    </div>
  )
}
