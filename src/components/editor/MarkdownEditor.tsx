import { Fragment, memo, useEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type SyntheticEvent } from 'react'
import { ArrowDown, ArrowUp, Bold, Copy, GripVertical, MessageSquareQuote, Plus, Search, Trash2, X } from 'lucide-react'
import { toast } from 'react-toastify'
import { splitIntoBlocks, type MarkdownBlock } from '../../lib/editorBlocks'
import { EDITOR_ELEMENTS, GROUP_LABELS, applyAction, replaceRange, type Edit, type EditorElement, type GroupId } from '../../lib/editorElements'
import { honorifics } from '../../lib/honorifics'
import { MarkdownRenderer } from '../MarkdownRenderer'
import { ElementDialog, type ArticleOption, type StickerRegistration } from './ElementDialog'
import { Button, IconButton, Modal } from './ui'
import { normalizeDoubleClickSelection } from './textSelection'
import { sourceRangeForRenderedText } from '../../lib/editorDoc'
import { EditorSelectionToolbar, type SelectionPopover } from './EditorSelectionToolbar'
import { controlClassName } from './ui.styles'

const GROUPS = Object.keys(GROUP_LABELS) as GroupId[]

const RenderedBlock = memo(function RenderedBlock({ markdown }: { markdown: string }) {
  return <MarkdownRenderer markdown={markdown || '‎'} />
})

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
  const [selectionRevision, setSelectionRevision] = useState(0)
  const [dialog, setDialog] = useState<{ element: EditorElement; start: number; end: number; initialValues?: Record<string, string> } | null>(null)
  const [codeOpen, setCodeOpen] = useState(false)
  const [codeCopied, setCodeCopied] = useState(false)
  const [selectedCode, setSelectedCode] = useState(0)
  const [hoveredBlock, setHoveredBlock] = useState<number | null>(null)
  const [pendingBlock, setPendingBlock] = useState<number | null>(null)
  const [requestedPopover, setRequestedPopover] = useState<SelectionPopover>(null)
  const [honorificOpen, setHonorificOpen] = useState(false)
  const [honorificSearch, setHonorificSearch] = useState('')
  const [toolbarTextarea, setToolbarTextarea] = useState<HTMLTextAreaElement | null>(null)
  const [previewSelection, setPreviewSelection] = useState<{ index: number; start: number; end: number; left: number; top: number } | null>(null)
  const editorRef = useRef<HTMLDivElement>(null)
  const blockRefs = useRef(new Map<number, HTMLTextAreaElement>())
  const pendingRef = useRef<HTMLTextAreaElement>(null)

  const blocks = useMemo(() => splitIntoBlocks(value), [value])
  const renderedBlocks = useMemo(() => splitIntoBlocks(previewValue), [previewValue])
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
    const groups = new Map<string, { key: string; label: string; file: string }>()
    for (const [key, config] of Object.entries(honorifics)) {
      const signature = `${config.file}\u0000${config.label}`
      const current = groups.get(signature)
      if (!current || key.length < current.key.length) groups.set(signature, { key, label: config.label, file: config.file })
    }
    return [...groups.values()].filter((item) => `${item.key} ${item.label}`.toLocaleLowerCase().includes(honorificSearch.trim().toLocaleLowerCase()))
  }, [honorificSearch])

  const getRange = (): [number, number] => activeSelection

  function capturePreviewSelection(index: number) {
    const selection = window.getSelection()
    const selected = selection?.toString() ?? ''
    if (!selection || !selected.trim()) { setPreviewSelection(null); return }
    const block = blocks[index]
    if (!block) return
    const range = sourceRangeForRenderedText(block.text, selected)
    if (!range) return
    const rect = selection.getRangeAt(0).getBoundingClientRect()
    setPreviewSelection({ index, start: range[0], end: range[1], left: Math.min(Math.max(rect.left, 8), window.innerWidth - 120), top: Math.max(8, rect.top - 48) })
  }

  function formatPreviewSelection(kind: 'bold' | 'quote') {
    if (!previewSelection) return
    const block = blocks[previewSelection.index]
    if (!block) return
    const { start, end } = previewSelection
    let updated = block.text
    if (kind === 'bold') {
      const selected = updated.slice(start, end)
      if (start >= 2 && end + 2 <= updated.length && updated.slice(start - 2, start) === '**' && updated.slice(end, end + 2) === '**') {
        updated = updated.slice(0, start - 2) + selected + updated.slice(end + 2)
      } else updated = updated.slice(0, start) + `**${selected}**` + updated.slice(end)
    } else {
      const lineStart = updated.lastIndexOf('\\n', start - 1) + 1
      const newline = updated.indexOf('\\n', end)
      const lineEnd = newline < 0 ? updated.length : newline
      const lines = updated.slice(lineStart, lineEnd).split('\\n')
      const remove = lines.every((line) => /^> ?/.test(line))
      const changed = lines.map((line) => remove ? line.replace(/^> ?/, '') : `> ${line}`).join('\\n')
      updated = updated.slice(0, lineStart) + changed + updated.slice(lineEnd)
    }
    onChange(value.slice(0, block.start) + updated + value.slice(block.end))
    setPreviewSelection(null)
    window.getSelection()?.removeAllRanges()
  }

  function setBlockRef(index: number, textarea: HTMLTextAreaElement | null) {
    if (textarea) blockRefs.current.set(index, textarea)
    else blockRefs.current.delete(index)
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

  function updateBlock(index: number, text: string) {
    const block = blocks[index]
    if (!block) return
    onChange(value.slice(0, block.start) + text + value.slice(block.end))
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

  function moveCaretAcrossBlocks(index: number, direction: -1 | 1) {
    const targetIndex = index + direction
    if (targetIndex < 0 || targetIndex >= blocks.length) return
    setActiveBlock(targetIndex)
    requestAnimationFrame(() => {
      const textarea = blockRefs.current.get(targetIndex)
      setToolbarTextarea(textarea ?? null)
      textarea?.focus()
      const position = direction < 0 ? textarea?.value.length ?? 0 : 0
      textarea?.setSelectionRange(position, position)
      const target = blocks[targetIndex]
      if (target && textarea) setActiveSelection([target.start + position, target.start + position])
    })
  }

  function addBlockAfter(index: number) {
    setActiveBlock(null)
    setPendingBlock(index)
    requestAnimationFrame(() => {
      pendingRef.current?.focus()
    })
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
    setPendingBlock(null)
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

  function commitPendingBlock(text: string) {
    if (pendingBlock === null) return
    if (!text) {
      setPendingBlock(null)
      return
    }
    insertTextAfter(pendingBlock, text)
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
    onChange(edit.value)
    setActiveBlock(index)
    const nextBlocks = splitIntoBlocks(edit.value)
    const newStart = nextBlocks[index]?.start ?? start
    requestAnimationFrame(() => {
      const textarea = blockRefs.current.get(index)
      setToolbarTextarea(textarea ?? null)
      textarea?.focus()
      if (textarea) {
        resizeTextarea(textarea)
        textarea.setSelectionRange(edit.start, edit.end)
        setActiveSelection([newStart + edit.start, newStart + edit.end])
      }
    })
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

  function handleElementClick(element: EditorElement) {
    if (element.id === 'spoiler') {
      if (activeBlock === null && blocks.length) beginEdit(0)
      setRequestedPopover('spoiler')
      setHonorificOpen(false)
      return
    }
    if (element.id === 'honorific') {
      setHonorificOpen((open) => !open)
      setHonorificSearch('')
      setRequestedPopover(null)
      return
    }
    run(element)
  }

  function insertHonorific(key: string) {
    const text = `(${key})`
    if (activeBlock !== null) {
      const block = blocks[activeBlock]
      if (block) {
        const start = Math.max(0, activeSelection[0] - block.start)
        const end = Math.max(start, activeSelection[1] - block.start)
        const edit = replaceRange(block.text, start, end, text)
        commit(replaceRange(value, block.start, block.end, edit.value, [edit.start, edit.start]), block.start, activeBlock)
      }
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

  function updateSelection(index: number, event: SyntheticEvent<HTMLTextAreaElement>) {
    const textarea = event.currentTarget
    const block = blocks[index]
    if (!block) return
    setSelectionRevision((revision) => revision + 1)
    setActiveSelection([block.start + textarea.selectionStart, block.start + textarea.selectionEnd])
  }

  function onDoubleClick(index: number, event: MouseEvent<HTMLTextAreaElement>) {
    const textarea = event.currentTarget
    const block = blocks[index]
    if (!block) return
    normalizeDoubleClickSelection(textarea)
    setSelectionRevision((revision) => revision + 1)
    setActiveSelection([block.start + textarea.selectionStart, block.start + textarea.selectionEnd])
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

  function handleBlockKeyDown(index: number, event: KeyboardEvent<HTMLTextAreaElement>) {
    const textarea = event.currentTarget
    if (event.key === 'Escape' || (event.ctrlKey && event.key === 'Enter')) {
      event.preventDefault()
      setActiveBlock(null)
      setToolbarTextarea(null)
      return
    }
    if (event.key === 'ArrowUp' && textarea.selectionStart === 0 && textarea.selectionEnd === 0) {
      event.preventDefault()
      moveCaretAcrossBlocks(index, -1)
    } else if (event.key === 'ArrowDown' && textarea.selectionStart === textarea.value.length && textarea.selectionEnd === textarea.value.length) {
      event.preventDefault()
      moveCaretAcrossBlocks(index, 1)
    }
  }

  function handlePendingKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Escape' || (event.ctrlKey && event.key === 'Enter')) {
      event.preventDefault()
      setPendingBlock(null)
    }
  }

  function handleEditorBlur(event: FocusEvent<HTMLDivElement>) {
    const relatedTarget = event.relatedTarget
    if (relatedTarget instanceof HTMLElement && relatedTarget.closest('[data-editor-selection-toolbar]')) return
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setActiveBlock(null)
      setPendingBlock(null)
      setToolbarTextarea(null)
    }
  }

  return (
    <div ref={editorRef} className="grid gap-3" onBlur={handleEditorBlur}>
      <div className="sticky top-2 z-20 grid gap-2 rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface)]/95 p-2 shadow-[var(--shadow-card)] backdrop-blur">
        <div role="tablist" aria-label="گروه دکمه‌ها" className="flex flex-wrap gap-1">
          {GROUPS.map((id) => (
            <Button key={id} type="button" variant={group === id ? 'secondary' : 'ghost'} size="sm" role="tab" aria-selected={group === id} onClick={() => setGroup(id)} className="min-h-10">
              {GROUP_LABELS[id]}
            </Button>
          ))}
          <Button type="button" variant="secondary" size="sm" onClick={() => setCodeOpen(true)} className="ms-auto">نمایش کد</Button>
        </div>
        <div className="flex flex-wrap gap-1.5" role="toolbar" aria-label={GROUP_LABELS[group]}>
          {visible.map((element) => (
            <Button key={element.id} type="button" size="sm" onClick={() => handleElementClick(element)} title={element.hint}>
              {element.label}
            </Button>
          ))}
        </div>
        {honorificOpen && (
          <div role="dialog" aria-label="دعا و لقب" className="absolute end-2 top-full z-[70] mt-2 grid max-h-[min(70vh,28rem)] w-[min(24rem,calc(100vw-2rem))] grid-rows-[auto_auto_minmax(0,1fr)] gap-2 rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface)] p-3 text-[var(--text)] shadow-[var(--shadow-card)]">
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
                  <img src={`${import.meta.env.BASE_URL}honorifics/${item.file}`} alt="" className="size-8 shrink-0 object-contain" />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  <span dir="auto" className="shrink-0 rounded bg-[var(--surface-alt)] px-2 py-1 font-mono text-xs">({item.key})</span>
                </button>
              )) : <p className="m-0 p-3 text-sm text-[var(--text-secondary)]">موردی پیدا نشد.</p>}
            </div>
          </div>
        )}
      </div>

      <div className="blog-scope rounded-[var(--radius-card)] border border-[var(--border-light)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)] sm:p-6">
        {value.length === 0 && (
          <p className="m-0 mb-3 rounded-[var(--radius-md)] bg-[var(--surface-alt)] p-4 text-sm text-[var(--text-secondary)]">
            متن مقاله را بنویسید؛ برای شروع روی این بلوک خالی کلیک کنید یا «افزودن متن» را بزنید.
          </p>
        )}
        <div className="article-lang grid gap-2" dir="rtl">
          {blocks.map((block: MarkdownBlock, index) => {
            const editing = activeBlock === index
            return (
              <Fragment key={`${block.start}-${index}`}>
                <div className="group relative">
                  {editing ? (
                    <textarea
                      ref={(element) => setBlockRef(index, element)}
                      value={block.text}
                      autoFocus
                      aria-label={`ویرایش بلوک ${index + 1}`}
                      onChange={(event) => updateBlock(index, event.target.value)}
                      onSelect={(event) => updateSelection(index, event)}
                      onKeyUp={(event) => updateSelection(index, event)}
                      onDoubleClick={(event) => onDoubleClick(index, event)}
                      onKeyDown={(event) => handleBlockKeyDown(index, event)}
                      className={`${controlClassName} min-h-12 resize-none overflow-hidden p-3 font-mono leading-7`}
                      dir="auto"
                    />
                  ) : (
                    <button
                      type="button"
                      aria-label={`ویرایش بلوک ${index + 1}`}
                      onClick={() => {
                        if (window.getSelection()?.toString().trim()) return
                        beginEdit(index)
                      }}
                      onMouseUp={() => capturePreviewSelection(index)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          beginEdit(index)
                        }
                      }}
                      onMouseEnter={() => setHoveredBlock(index)}
                      onMouseLeave={() => setHoveredBlock(null)}
                      className={`block w-full min-w-0 rounded-[var(--radius-sm)] border border-transparent bg-transparent p-2 text-start transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--info)] motion-reduce:transition-none ${hoveredBlock === index ? 'border-[var(--border-light)] bg-[var(--surface-alt)]/40' : ''}`}
                    >
                      {renderedBlocks[index]?.text.trim()
                        ? <RenderedBlock markdown={renderedBlocks[index].text} />
                        : <span className="text-sm text-[var(--text-secondary)]">بلوک خالی؛ برای نوشتن کلیک کنید.</span>}
                    </button>
                  )}
                  <div className="absolute end-1 top-1 z-10 flex -translate-y-1/2 gap-0.5 rounded-full border border-[var(--border-light)] bg-[var(--surface)] p-0.5 opacity-0 shadow-[var(--shadow-card)] transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                    <span className="hidden items-center text-[var(--text-secondary)] sm:inline-flex" aria-hidden="true"><GripVertical className="size-3.5" /></span>
                    <IconButton label="حذف بلوک" onClick={() => deleteBlock(index)}><Trash2 aria-hidden="true" className="size-3.5" /></IconButton>
                    <IconButton label="انتقال بلوک به بالا" disabled={index === 0} onClick={() => reorderBlock(index, -1)}><ArrowUp aria-hidden="true" className="size-3.5" /></IconButton>
                    <IconButton label="انتقال بلوک به پایین" disabled={index === blocks.length - 1} onClick={() => reorderBlock(index, 1)}><ArrowDown aria-hidden="true" className="size-3.5" /></IconButton>
                  </div>
                </div>
                {pendingBlock === index ? (
                  <textarea
                    ref={pendingRef}
                    aria-label="متن جدید"
                    placeholder="متن جدید را بنویسید…"
                    onChange={(event) => commitPendingBlock(event.target.value)}
                    onKeyDown={handlePendingKeyDown}
                    className={`${controlClassName} min-h-12 resize-none overflow-hidden p-3 font-mono leading-7`}
                    dir="auto"
                  />
                ) : (
                  <div className="flex justify-center py-1">
                    <Button type="button" variant="ghost" size="sm" icon={<Plus aria-hidden="true" className="size-4" />} onClick={() => addBlockAfter(index)}>
                      افزودن متن
                    </Button>
                  </div>
                )}
              </Fragment>
            )
          })}
        </div>
      </div>

      {previewSelection && (
        <div className="fixed z-[90] flex gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--surface)] p-1 shadow-[var(--shadow-card)]" style={{ left: previewSelection.left, top: previewSelection.top }} role="toolbar" aria-label="قالب‌بندی متن انتخاب‌شده">
          <IconButton label="پررنگ" className="size-10 min-h-10" onMouseDown={(event) => event.preventDefault()} onClick={() => formatPreviewSelection('bold')}><Bold aria-hidden="true" className="size-5" /></IconButton>
          <IconButton label="نقل‌قول" className="size-10 min-h-10" onMouseDown={(event) => event.preventDefault()} onClick={() => formatPreviewSelection('quote')}><MessageSquareQuote aria-hidden="true" className="size-5" /></IconButton>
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
