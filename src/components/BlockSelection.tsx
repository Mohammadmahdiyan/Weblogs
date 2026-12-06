import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Copy, Link2, Link2Off, X } from 'lucide-react'
import { toast } from 'react-toastify'
import { copyToClipboard } from '../lib/clipboard'
import { telegramBlocks } from '../lib/telegram'
import { telegramOptions } from '../lib/telegramOptions'

/** The top-level blocks of the article: `remarkBlockSelect` (markdown.ts) wraps each in `<div data-block …>`. */
const BLOCKS = ':scope > [data-block]'
/** How close to the top / bottom edge of the screen a drag starts to scroll the page. */
const EDGE_PX = 80

const articleBodyOf = (root: HTMLElement | null) => root?.querySelector<HTMLElement>('.article-body') ?? null
const blocksOf = (body: HTMLElement) => Array.from(body.querySelectorAll<HTMLElement>(BLOCKS))

const BAR_BUTTON =
  'inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-sm font-medium text-[var(--text)] hover:bg-[var(--surface-alt)] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--info)]'

/**
 * Selection mode, like choosing messages in Telegram: every block of the article gets a check mark; click one to tick
 * it (or press on one and drag up or down, with the mouse, or with a finger on the check mark, to tick a whole run);
 * the bar at the bottom copies only the ticked blocks, after asking whether the copy should keep its links.
 */
export function BlockSelection({
  bodyRef,
  markdown,
  pageUrl,
  active,
  onClose,
}: {
  bodyRef: RefObject<HTMLElement | null>
  markdown: string
  pageUrl: string
  active: boolean
  onClose: () => void
}) {
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set())
  const [asking, setAsking] = useState(false)
  // The handlers below live as long as the mode does, so they read the current choice from here.
  const selectedRef = useRef<ReadonlySet<number>>(selected)

  function update(next: ReadonlySet<number>) {
    selectedRef.current = next
    setSelected(next)
  }

  const close = useCallback(() => {
    update(new Set())
    setAsking(false)
    onClose()
  }, [onClose])
  const closeRef = useRef(close)
  useEffect(() => {
    closeRef.current = close
  }, [close])

  // Turns the mode on: the article gets `data-select-mode`, and each block becomes a checkbox for assistive tools.
  useEffect(() => {
    if (!active) return
    const body = articleBodyOf(bodyRef.current)
    if (!body) return
    body.setAttribute('data-select-mode', '')
    const blocks = blocksOf(body)
    for (const block of blocks) {
      block.setAttribute('role', 'checkbox')
      block.setAttribute('aria-checked', 'false')
      block.tabIndex = 0
    }
    return () => {
      body.removeAttribute('data-select-mode')
      for (const block of blocks) {
        for (const name of ['role', 'aria-checked', 'data-selected', 'tabindex']) block.removeAttribute(name)
      }
    }
  }, [active, bodyRef])

  // Shows which blocks are ticked.
  useEffect(() => {
    if (!active) return
    const body = articleBodyOf(bodyRef.current)
    if (!body) return
    blocksOf(body).forEach((block, index) => {
      const on = selected.has(index)
      block.setAttribute('data-selected', on ? 'true' : 'false')
      block.setAttribute('aria-checked', on ? 'true' : 'false')
    })
  }, [active, selected, bodyRef])

  // Click, drag and keyboard.
  useEffect(() => {
    if (!active) return
    const body = articleBodyOf(bodyRef.current)
    if (!body) return

    let drag: { start: number; target: boolean; base: ReadonlySet<number> } | null = null
    let swallowClick = false

    const indexAt = (target: EventTarget | null): number => {
      const block = target instanceof Element ? target.closest<HTMLElement>('[data-block]') : null
      return block && block.parentElement === body ? blocksOf(body).indexOf(block) : -1
    }
    const toggle = (index: number) => {
      const next = new Set(selectedRef.current)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      update(next)
    }
    const applyDrag = (current: number) => {
      if (!drag) return
      const next = new Set(drag.base)
      for (let index = Math.min(drag.start, current); index <= Math.max(drag.start, current); index += 1) {
        if (drag.target) next.add(index)
        else next.delete(index)
      }
      update(next)
    }

    const onPointerDown = (event: PointerEvent) => {
      swallowClick = false
      if (event.button !== 0) return
      const index = indexAt(event.target)
      if (index < 0) return
      const onCheck = event.target instanceof Element && event.target.closest('.block-check') !== null
      // A finger scrolls the page, so only its check mark starts a drag (it has `touch-action: none`); a tap anywhere else is a click.
      if (event.pointerType !== 'mouse' && !onCheck) return
      event.preventDefault()
      drag = { start: index, target: !selectedRef.current.has(index), base: new Set(selectedRef.current) }
      swallowClick = true
      applyDrag(index)
    }
    const onPointerMove = (event: PointerEvent) => {
      if (!drag) return
      const index = indexAt(document.elementFromPoint(event.clientX, event.clientY))
      if (index >= 0) applyDrag(index)
      if (event.clientY < EDGE_PX) window.scrollBy(0, -14)
      else if (event.clientY > window.innerHeight - EDGE_PX) window.scrollBy(0, 14)
    }
    const onPointerEnd = () => {
      drag = null
      // The click that follows a drag must not tick the block once more.
      window.setTimeout(() => {
        swallowClick = false
      }, 50)
    }
    // Capture: nothing inside the article (a link, a video, the copy-by-click of headings) may react meanwhile.
    const onClick = (event: MouseEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (swallowClick) {
        swallowClick = false
        return
      }
      const index = indexAt(event.target)
      if (index >= 0) toggle(index)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.key !== ' ' && event.key !== 'Enter') || !(event.target instanceof HTMLElement)) return
      const index = event.target.hasAttribute('data-block') ? indexAt(event.target) : -1
      if (index < 0) return
      event.preventDefault()
      toggle(index)
    }
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current()
    }

    body.addEventListener('pointerdown', onPointerDown, true)
    body.addEventListener('click', onClick, true)
    body.addEventListener('keydown', onKeyDown)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerEnd)
    window.addEventListener('pointercancel', onPointerEnd)
    document.addEventListener('keydown', onEscape)
    return () => {
      body.removeEventListener('pointerdown', onPointerDown, true)
      body.removeEventListener('click', onClick, true)
      body.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerEnd)
      window.removeEventListener('pointercancel', onPointerEnd)
      document.removeEventListener('keydown', onEscape)
    }
  }, [active, bodyRef])

  function selectAll() {
    const body = articleBodyOf(bodyRef.current)
    if (body) update(new Set(blocksOf(body).map((_, index) => index)))
  }

  async function copySelected(links: boolean) {
    const body = articleBodyOf(bodyRef.current)
    if (!body) return
    const blocks = blocksOf(body)
    const ranges = [...selected]
      .sort((first, second) => first - second)
      .map((index) => ({ start: Number(blocks[index]?.dataset.blockSrc), end: Number(blocks[index]?.dataset.blockEnd) }))
      .filter((range) => Number.isFinite(range.start) && Number.isFinite(range.end))
    try {
      const payload = telegramBlocks(markdown, ranges, telegramOptions(pageUrl, links))
      if (!payload) throw new Error('There is no text in the chosen blocks.')
      await copyToClipboard(payload)
      toast.success(`${selected.size.toLocaleString('fa-IR')} بخش${links ? '' : ' (بدون لینک)'} با موفقیت کپی شد.`)
      close()
    } catch (error) {
      console.error('Copying the chosen blocks failed:', error)
      toast.error('کپی کردن بخش‌های انتخاب‌شده با شکست مواجه شد. دلیلش در کنسول مرورگر نوشته شده است.')
    }
  }

  if (!active) return null
  const count = selected.size

  return createPortal(
    <div
      role="toolbar"
      aria-label="کپی بخش‌های انتخاب‌شده"
      dir="rtl"
      className="fixed inset-x-0 bottom-4 z-[60] flex justify-center px-3 print:hidden"
    >
      <div className="flex max-w-full flex-wrap items-center justify-center gap-2 rounded-[var(--radius-card)] border border-[var(--border-light)] bg-[var(--surface)] p-2 text-[var(--text)] shadow-[var(--shadow-card)]">
        {asking ? (
          <>
            <span className="px-2 text-sm font-medium">{count.toLocaleString('fa-IR')} بخش؛ کپی چطور باشد؟</span>
            <button type="button" className={BAR_BUTTON} onClick={() => void copySelected(true)}>
              <Link2 aria-hidden="true" className="size-4" />
              با لینک
            </button>
            <button type="button" className={BAR_BUTTON} onClick={() => void copySelected(false)}>
              <Link2Off aria-hidden="true" className="size-4" />
              بدون لینک
            </button>
            <button type="button" className={BAR_BUTTON} onClick={() => setAsking(false)}>
              بازگشت
            </button>
          </>
        ) : (
          <>
            <span className="px-2 text-sm font-medium">
              {count > 0 ? `${count.toLocaleString('fa-IR')} بخش انتخاب شد` : 'بخش‌ها را تیک بزنید'}
            </span>
            <button type="button" className={BAR_BUTTON} disabled={count === 0} onClick={() => setAsking(true)}>
              <Copy aria-hidden="true" className="size-4" />
              کپی
            </button>
            <button type="button" className={BAR_BUTTON} onClick={selectAll}>
              انتخاب همه
            </button>
            <button type="button" className={BAR_BUTTON} onClick={close} aria-label="لغو انتخاب" title="لغو (Esc)">
              <X aria-hidden="true" className="size-4" />
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}
