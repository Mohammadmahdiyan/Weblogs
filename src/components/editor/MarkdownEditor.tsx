import { Fragment, memo, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type SyntheticEvent } from 'react'
import { ArrowDown, ArrowUp, Clipboard, Copy, GripVertical, Link2, Plus, Quote, Scissors, Trash2 } from 'lucide-react'
import { toast } from 'react-toastify'
import { splitIntoBlocks, type MarkdownBlock } from '../../lib/editorBlocks'
import { EDITOR_ELEMENTS, GROUP_LABELS, applyAction, elementById, replaceRange, type Edit, type EditorElement, type GroupId } from '../../lib/editorElements'
import { MarkdownRenderer } from '../MarkdownRenderer'
import { ElementDialog, type ArticleOption } from './ElementDialog'
import { Button, IconButton, Modal } from './ui'
import { normalizeDoubleClickSelection } from './textSelection'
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
  articles,
  registerFile,
}: {
  value: string
  onChange: (value: string) => void
  previewValue: string
  fullMarkdown: string
  articles: readonly ArticleOption[]
  registerFile: (file: File) => string
}) {
  const [group, setGroup] = useState<GroupId>('text')
  const [activeBlock, setActiveBlock] = useState<number | null>(null)
  const [activeSelection, setActiveSelection] = useState<[number, number]>([0, 0])
  const [dialog, setDialog] = useState<{ element: EditorElement; start: number; end: number; initialValues?: Record<string, string> } | null>(null)
  const [codeOpen, setCodeOpen] = useState(false)
  const [codeCopied, setCodeCopied] = useState(false)
  const [hoveredBlock, setHoveredBlock] = useState<number | null>(null)
  const [pendingBlock, setPendingBlock] = useState<number | null>(null)
  const editorRef = useRef<HTMLDivElement>(null)
  const blockRefs = useRef(new Map<number, HTMLTextAreaElement>())
  const pendingRef = useRef<HTMLTextAreaElement>(null)

  const blocks = useMemo(() => splitIntoBlocks(value), [value])
  const renderedBlocks = useMemo(() => splitIntoBlocks(previewValue), [previewValue])
  const visible = useMemo(() => EDITOR_ELEMENTS.filter((element) => element.group === group), [group])

  const getRange = (): [number, number] => activeSelection

  function setBlockRef(index: number, textarea: HTMLTextAreaElement | null) {
    if (textarea) blockRefs.current.set(index, textarea)
    else blockRefs.current.delete(index)
  }

  function beginEdit(index: number) {
    setActiveBlock(index)
    requestAnimationFrame(() => {
      const textarea = blockRefs.current.get(index)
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

  function updateSelection(index: number, event: SyntheticEvent<HTMLTextAreaElement>) {
    const textarea = event.currentTarget
    const block = blocks[index]
    if (!block) return
    setActiveSelection([block.start + textarea.selectionStart, block.start + textarea.selectionEnd])
  }

  function onDoubleClick(index: number, event: MouseEvent<HTMLTextAreaElement>) {
    const textarea = event.currentTarget
    const block = blocks[index]
    if (!block) return
    normalizeDoubleClickSelection(textarea)
    setActiveSelection([block.start + textarea.selectionStart, block.start + textarea.selectionEnd])
  }

  async function copySelection() {
    const [start, end] = getRange()
    if (end <= start) return
    try {
      await navigator.clipboard.writeText(value.slice(start, end))
      toast.success('متن انتخاب‌شده کپی شد.')
    } catch {
      toast.error('دسترسی به کلیپ‌بورد ممکن نشد؛ از میانبر کپی مرورگر استفاده کنید.')
    }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(fullMarkdown)
      setCodeCopied(true)
      toast.success('کد متن مقاله کپی شد.')
      window.setTimeout(() => setCodeCopied(false), 1500)
    } catch {
      setCodeCopied(false)
      toast.error('کپی نشد؛ متن را از کادر انتخاب و کپی کنید.')
    }
  }

  async function cutSelection() {
    const [start, end] = getRange()
    if (end <= start) return
    try {
      await navigator.clipboard.writeText(value.slice(start, end))
    } catch {
      toast.error('برش انجام نشد؛ دسترسی به کلیپ‌بورد ممکن نیست.')
      return
    }
    onChange(replaceRange(value, start, end, '').value)
    toast.success('متن انتخاب‌شده بریده شد.')
  }

  async function pasteSelection() {
    const [start, end] = getRange()
    try {
      const pasted = await navigator.clipboard.readText()
      onChange(replaceRange(value, start, end, pasted).value)
    } catch {
      toast.error('دسترسی به کلیپ‌بورد ممکن نشد؛ از میانبر جایگذاری مرورگر استفاده کنید.')
    }
  }

  async function openLinkDialog() {
    const link = elementById('link')
    if (!link) return
    let clipboardUrl = ''
    try {
      const clipboard = await navigator.clipboard.readText()
      if (/^https?:\/\//.test(clipboard.trim())) clipboardUrl = clipboard.trim()
    } catch {
      // Clipboard access can be denied by the browser.
    }
    const [start, end] = getRange()
    setDialog({ element: link, start, end, initialValues: { kind: 'url', url: clipboardUrl } })
  }

  function handleBlockKeyDown(index: number, event: KeyboardEvent<HTMLTextAreaElement>) {
    const textarea = event.currentTarget
    if (event.key === 'Escape' || (event.ctrlKey && event.key === 'Enter')) {
      event.preventDefault()
      setActiveBlock(null)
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
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setActiveBlock(null)
      setPendingBlock(null)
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
            <Button key={element.id} type="button" size="sm" onClick={() => run(element)} title={element.hint}>
              {element.label}
            </Button>
          ))}
        </div>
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
                      onClick={() => beginEdit(index)}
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
        {activeBlock !== null && activeSelection[0] !== activeSelection[1] && (
          <div role="toolbar" aria-label="عملیات روی متن انتخاب‌شده" className="flex flex-wrap gap-1">
            <IconButton label="کپی متن انتخاب‌شده" onClick={() => void copySelection()}><Copy aria-hidden="true" className="size-4" /></IconButton>
            <IconButton label="برش متن انتخاب‌شده" onClick={() => void cutSelection()}><Scissors aria-hidden="true" className="size-4" /></IconButton>
            <IconButton label="جایگذاری از کلیپ‌بورد" onClick={() => void pasteSelection()}><Clipboard aria-hidden="true" className="size-4" /></IconButton>
            <IconButton label="تبدیل به نقل‌قول" onClick={() => {
              const quote = elementById('quote')
              if (quote) run(quote)
            }}><Quote aria-hidden="true" className="size-4" /></IconButton>
            <Button variant="ghost" size="sm" onClick={() => {
              const bold = elementById('bold')
              if (bold) run(bold)
            }} aria-label="پررنگ کردن"><b>ب</b></Button>
            <Button variant="ghost" size="sm" onClick={() => {
              const italic = elementById('italic')
              if (italic) run(italic)
            }} aria-label="کج کردن"><i>ک</i></Button>
            <Button variant="ghost" size="sm" onClick={() => {
              const strike = elementById('strike')
              if (strike) run(strike)
            }} aria-label="خط‌خورده کردن"><s>خ</s></Button>
            <Button variant="ghost" size="sm" onClick={() => void openLinkDialog()}><Link2 aria-hidden="true" className="size-4" /> افزودن لینک</Button>
          </div>
        )}
      </div>

      {dialog && (
        <ElementDialog
          element={dialog.element}
          initialText={value.slice(dialog.start, dialog.end)}
          initialValues={dialog.initialValues}
          articles={articles}
          registerFile={registerFile}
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
        <textarea
          aria-label="کد کامل index.md"
          readOnly
          value={fullMarkdown}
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
