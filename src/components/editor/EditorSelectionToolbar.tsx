import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Bold, Clipboard, Copy, Italic, Link2, MessageSquareQuote, Scissors, Strikethrough, EyeOff, TextCursorInput, X } from 'lucide-react'
import { toast } from 'react-toastify'
import { buildLink, buildSpoiler, buildTooltip, isValidEditorLinkTarget, quoteSelection, replaceRange, wrapSelection, type Edit, type SpoilerMode } from '../../lib/editorElements'
import { Button, IconButton } from './ui'
import type { ArticleOption } from './ElementDialog'

type ToolbarAction = 'bold' | 'italic' | 'strike' | 'quote' | 'spoiler' | 'link' | 'tooltip'
export type SelectionPopover = 'link' | 'tooltip' | 'spoiler' | null
type Point = { left: number; top: number }

function selectionPoint(textarea: HTMLTextAreaElement, start: number, end: number): DOMRect {
  const rect = textarea.getBoundingClientRect()
  const style = getComputedStyle(textarea)
  const mirror = document.createElement('div')
  const copiedStyles = [
    'boxSizing', 'width', 'height', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing',
    'lineHeight', 'padding', 'border', 'textAlign', 'textTransform', 'wordSpacing', 'direction',
  ] as const
  for (const property of copiedStyles) mirror.style[property] = style[property]
  mirror.style.position = 'fixed'
  mirror.style.left = `${rect.left}px`
  mirror.style.top = `${rect.top}px`
  mirror.style.visibility = 'hidden'
  mirror.style.overflow = 'hidden'
  mirror.style.whiteSpace = 'pre-wrap'
  mirror.style.overflowWrap = 'break-word'
  mirror.style.wordBreak = 'break-word'
  mirror.style.pointerEvents = 'none'
  mirror.append(document.createTextNode(textarea.value.slice(0, start)))
  const marker = document.createElement('span')
  marker.textContent = textarea.value.slice(start, end) || '\u200b'
  mirror.append(marker)
  document.body.append(mirror)
  mirror.scrollTop = textarea.scrollTop
  mirror.scrollLeft = textarea.scrollLeft
  const markerRect = marker.getBoundingClientRect()
  mirror.remove()
  return markerRect
}

function getToolbarPosition(textarea: HTMLTextAreaElement, start: number, end: number, height: number, width: number): Point {
  const marker = selectionPoint(textarea, start, end)
  const margin = 8
  const left = Math.min(Math.max(marker.left + marker.width / 2 - width / 2, margin), Math.max(margin, window.innerWidth - width - margin))
  const touch = window.matchMedia('(pointer: coarse)').matches
  const above = marker.top - height - (touch ? 28 : 10)
  const top = above >= margin ? above : Math.min(marker.bottom + (touch ? 30 : 10), window.innerHeight - height - margin)
  return { left, top: Math.max(margin, top) }
}

function ToolbarButton({
  label,
  children,
  onClick,
}: {
  label: string
  children: ReactNode
  onClick: () => void
}) {
  return (
    <IconButton
      label={label}
      tooltip={label}
      className="size-11 min-h-11 rounded-full"
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {children}
    </IconButton>
  )
}

export function EditorSelectionToolbar({
  textarea,
  selection,
  selectionRevision = 0,
  articles,
  onReplace,
  onRequestHandled,
  requestedPopover = null,
}: {
  textarea: HTMLTextAreaElement | null
  selection: [number, number]
  selectionRevision?: number
  articles: readonly ArticleOption[]
  onReplace: (edit: Edit) => void
  requestedPopover?: SelectionPopover
  onRequestHandled?: () => void
}) {
  const toolbarRef = useRef<HTMLDivElement>(null)
  const linkInputRef = useRef<HTMLInputElement>(null)
  const [position, setPosition] = useState<Point | null>(null)
  const [popover, setPopover] = useState<SelectionPopover>(null)
  const [linkValue, setLinkValue] = useState('')
  const [clipboardHint, setClipboardHint] = useState(false)
  const [tooltipValue, setTooltipValue] = useState('')
  const [spoilerMode, setSpoilerMode] = useState<SpoilerMode>('default')
  const [animationText, setAnimationText] = useState('')
  const [dismissedSelection, setDismissedSelection] = useState<string | null>(null)

  const selectionStart = selection[0]
  const selectionEnd = selection[1]
  const hasSelection = Boolean(textarea && selectionEnd > selectionStart)
  const activePopover = requestedPopover ?? popover
  const selectionKey = `${textarea?.id ?? textarea?.getAttribute('aria-label') ?? ''}:${selectionStart}:${selectionEnd}:${selectionRevision}`
  const isDismissed = dismissedSelection === selectionKey

  const placeToolbar = useCallback(() => {
    if (!textarea || isDismissed || (!hasSelection && !activePopover)) {
      setPosition(null)
      return
    }
    const toolbar = toolbarRef.current
    const width = Math.min(toolbar?.offsetWidth || 440, window.innerWidth - 16)
    const height = toolbar?.offsetHeight || 48
    setPosition(getToolbarPosition(textarea, selectionStart, selectionEnd, height, width))
  }, [textarea, selectionStart, selectionEnd, hasSelection, activePopover, isDismissed])

  useEffect(() => {
    const frame = requestAnimationFrame(placeToolbar)
    window.addEventListener('resize', placeToolbar)
    window.addEventListener('scroll', placeToolbar, true)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', placeToolbar)
      window.removeEventListener('scroll', placeToolbar, true)
    }
  }, [placeToolbar])

  useEffect(() => {
    if (activePopover === 'link') requestAnimationFrame(() => linkInputRef.current?.focus())
  }, [activePopover])

  function closePopover() {
    setPopover(null)
    onRequestHandled?.()
  }

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (toolbarRef.current?.contains(event.target as Node)) return
      if (event.target === textarea) return
      closePopover()
      setDismissedSelection(selectionKey)
      setPosition(null)
    }
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        closePopover()
        setDismissedSelection(selectionKey)
        setPosition(null)
        return
      }
      if (!textarea || event.target !== textarea || !event.ctrlKey || event.altKey || event.metaKey) return
      const key = event.key.toLowerCase()
      if (key === 'b' || key === 'i' || (key === 'x' && event.shiftKey)) {
        event.preventDefault()
        const action: ToolbarAction = key === 'b' ? 'bold' : key === 'i' ? 'italic' : 'strike'
        applyFormatting(action)
      } else if (key === 'k' && !event.shiftKey) {
        event.preventDefault()
        void openLinkPopover()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  })

  function currentRange(): [number, number] {
    if (!textarea) return selection
    return [textarea.selectionStart, textarea.selectionEnd]
  }

  function applyFormatting(action: ToolbarAction) {
    if (!textarea) return
    const [start, end] = currentRange()
    const ranges: Record<'bold' | 'italic' | 'strike', [string, string]> = {
      bold: ['**', '**'],
      italic: ['*', '*'],
      strike: ['~~', '~~'],
    }
    if (action === 'quote') onReplace(quoteSelection(textarea.value, start, end))
    else if (action === 'bold' || action === 'italic' || action === 'strike') {
      const [before, after] = ranges[action]
      onReplace(wrapSelection(textarea.value, start, end, before, after))
    }
  }

  async function copySelection() {
    if (!textarea) return
    const [start, end] = currentRange()
    if (end <= start) return
    try {
      await navigator.clipboard.writeText(textarea.value.slice(start, end))
      toast.success('متن انتخاب‌شده کپی شد.')
    } catch {
      toast.error('کپی از کلیپ‌بورد ممکن نشد؛ از میانبر Ctrl+C استفاده کنید.')
    }
  }

  async function cutSelection() {
    if (!textarea) return
    const [start, end] = currentRange()
    if (end <= start) return
    try {
      await navigator.clipboard.writeText(textarea.value.slice(start, end))
    } catch {
      toast.error('برش انجام نشد؛ دسترسی به کلیپ‌بورد ممکن نیست.')
      return
    }
    onReplace(replaceRange(textarea.value, start, end, ''))
    toast.success('متن انتخاب‌شده بریده شد.')
  }

  async function pasteSelection() {
    if (!textarea) return
    const [start, end] = currentRange()
    try {
      const pasted = await navigator.clipboard.readText()
      onReplace(replaceRange(textarea.value, start, end, pasted))
    } catch {
      toast.error('دسترسی به کلیپ‌بورد ممکن نشد؛ برای جایگذاری از میانبر Ctrl+V استفاده کنید.')
    }
  }

  async function openLinkPopover() {
    setPopover('link')
    setClipboardHint(false)
    let prefill = ''
    try {
      const clipboard = (await navigator.clipboard.readText()).trim()
      if (isValidEditorLinkTarget(clipboard)) prefill = clipboard
    } catch {
      // Clipboard access may be denied; the user can still enter a link.
    }
    setLinkValue(prefill)
    setClipboardHint(Boolean(prefill))
  }

  function applyLink(url: string) {
    if (!textarea) return
    const [start, end] = currentRange()
    if (!isValidEditorLinkTarget(url)) {
      toast.error('نشانی باید با http، https، mailto، tg یا مسیر همین سایت شروع شود.')
      return
    }
    onReplace(replaceRange(textarea.value, start, end, buildLink(textarea.value.slice(start, end), url)))
    closePopover()
  }

  function applyTooltip() {
    if (!textarea) return
    const [start, end] = currentRange()
    const word = textarea.value.slice(start, end)
    if (!word.trim() || !tooltipValue.trim()) {
      toast.error('واژه و توضیح آن را وارد کنید.')
      return
    }
    onReplace(replaceRange(textarea.value, start, end, buildTooltip(word, tooltipValue)))
    closePopover()
    setTooltipValue('')
  }

  function applySpoiler() {
    if (!textarea) return
    const [start, end] = currentRange()
    const selected = textarea.value.slice(start, end)
    if (!selected.trim()) {
      toast.error('ابتدا بخشی از متن را انتخاب کنید.')
      return
    }
    onReplace(replaceRange(textarea.value, start, end, buildSpoiler(selected, spoilerMode, animationText)))
    closePopover()
  }

  function handlePopoverKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      closePopover()
      textarea?.focus()
    }
  }

  if ((!hasSelection && !activePopover) || isDismissed || !textarea || !position) return null

  return createPortal(
    <div
      ref={toolbarRef}
      className="fixed z-[80] flex w-[min(440px,calc(100vw-16px))] flex-wrap items-center justify-center gap-0.5 rounded-full border border-[var(--border-strong)] bg-[var(--surface)] p-1 shadow-[var(--shadow-card)]"
      style={{ left: position.left, top: position.top }}
      data-editor-selection-toolbar=""
      onKeyDown={handlePopoverKeyDown}
      onMouseDown={(event) => {
        if ((event.target as HTMLElement).closest('button')) event.preventDefault()
      }}
      role="toolbar"
      aria-label="قالب‌بندی متن انتخاب‌شده"
    >
      <ToolbarButton label="کپی" onClick={() => void copySelection()}><Copy aria-hidden="true" className="size-6" /></ToolbarButton>
      <ToolbarButton label="برش" onClick={() => void cutSelection()}><Scissors aria-hidden="true" className="size-6" /></ToolbarButton>
      <ToolbarButton label="جایگذاری" onClick={() => void pasteSelection()}><Clipboard aria-hidden="true" className="size-6" /></ToolbarButton>
      <ToolbarButton label="نقل‌قول" onClick={() => applyFormatting('quote')}><MessageSquareQuote aria-hidden="true" className="size-6" /></ToolbarButton>
      <ToolbarButton label="سانسور" onClick={() => setPopover('spoiler')}><EyeOff aria-hidden="true" className="size-6" /></ToolbarButton>
      <ToolbarButton label="پررنگ" onClick={() => applyFormatting('bold')}><Bold aria-hidden="true" className="size-6" /></ToolbarButton>
      <ToolbarButton label="کج" onClick={() => applyFormatting('italic')}><Italic aria-hidden="true" className="size-6" /></ToolbarButton>
      <ToolbarButton label="خط‌خورده" onClick={() => applyFormatting('strike')}><Strikethrough aria-hidden="true" className="size-6" /></ToolbarButton>
      <ToolbarButton label="پیوند" onClick={() => void openLinkPopover()}><Link2 aria-hidden="true" className="size-6" /></ToolbarButton>
      <ToolbarButton label="راهنمای واژه" onClick={() => setPopover('tooltip')}><TextCursorInput aria-hidden="true" className="size-6" /></ToolbarButton>

      {popover && (
        <div
          role="dialog"
          aria-label={activePopover === 'link' ? 'افزودن پیوند' : activePopover === 'tooltip' ? 'راهنمای واژه' : 'تنظیم متن سانسور'}
          className="absolute start-0 top-full z-[81] mt-2 grid w-[min(320px,calc(100vw-24px))] gap-3 rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface)] p-3 text-start text-[var(--text)] shadow-[var(--shadow-card)]"
        >
          <div className="flex items-center justify-between gap-2">
            <strong className="text-sm">{activePopover === 'link' ? 'افزودن پیوند' : activePopover === 'tooltip' ? 'راهنمای واژه' : 'تنظیم متن سانسور'}</strong>
            <IconButton label="بستن" className="size-8 min-h-8" onClick={closePopover}><X aria-hidden="true" className="size-4" /></IconButton>
          </div>
          {activePopover === 'link' && (
            <form onSubmit={(event) => { event.preventDefault(); applyLink(linkValue) }} className="grid gap-2">
              <input
                ref={linkInputRef}
                aria-label="نشانی پیوند"
                dir="ltr"
                value={linkValue}
                onChange={(event) => { setLinkValue(event.target.value); setClipboardHint(false) }}
                placeholder="https://… یا /مسیر"
                className="min-h-10 w-full rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-sm text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--info)]"
              />
              {clipboardHint && <p className="m-0 text-xs text-[var(--text-secondary)]">از کلیپ‌بورد پر شد</p>}
              <label className="grid gap-1 text-xs font-semibold">
                مقالهٔ همین سایت
                <select
                  aria-label="مقالهٔ همین سایت"
                  defaultValue=""
                  onChange={(event) => { if (event.target.value) applyLink(event.target.value) }}
                  className="min-h-10 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface)] px-2 text-sm font-normal text-[var(--text)]"
                >
                  <option value="">انتخاب مقاله…</option>
                  {articles.map((article) => <option key={article.path} value={article.path}>{article.title}</option>)}
                </select>
              </label>
              <Button type="submit" variant="primary">افزودن پیوند</Button>
            </form>
          )}
          {activePopover === 'tooltip' && (
            <form onSubmit={(event) => { event.preventDefault(); applyTooltip() }} className="grid gap-2">
              <label className="grid gap-1 text-xs font-semibold">
                توضیح واژه
                <input autoFocus value={tooltipValue} onChange={(event) => setTooltipValue(event.target.value)} className="min-h-10 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-sm font-normal text-[var(--text)]" />
              </label>
              <Button type="submit" variant="primary">افزودن راهنما</Button>
            </form>
          )}
          {activePopover === 'spoiler' && (
            <div className="grid gap-2">
              <label className="flex min-h-9 items-center gap-2 text-sm">
                <input type="radio" name="spoiler-mode" checked={spoilerMode === 'default'} onChange={() => setSpoilerMode('default')} />
                پیش‌فرض (نعوذ بالله)
              </label>
              <label className="flex min-h-9 items-center gap-2 text-sm">
                <input type="radio" name="spoiler-mode" checked={spoilerMode === 'custom'} onChange={() => setSpoilerMode('custom')} />
                متن دلخواه
              </label>
              {spoilerMode === 'custom' && (
                <input aria-label="متن دلخواه سانسور" autoFocus value={animationText} onChange={(event) => setAnimationText(event.target.value)} className="min-h-10 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-sm text-[var(--text)]" />
              )}
              <label className="flex min-h-9 items-center gap-2 text-sm">
                <input type="radio" name="spoiler-mode" checked={spoilerMode === 'none'} onChange={() => setSpoilerMode('none')} />
                بدون متن
              </label>
              <Button type="button" variant="primary" onClick={applySpoiler}>افزودن سانسور</Button>
            </div>
          )}
        </div>
      )}
    </div>,
    document.body,
  )
}
