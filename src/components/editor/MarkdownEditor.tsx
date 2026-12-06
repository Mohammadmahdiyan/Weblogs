import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { Clipboard, Copy, Link2, Quote, Scissors, X } from 'lucide-react'
import { EDITOR_ELEMENTS, GROUP_LABELS, applyAction, elementById, replaceRange, wordRangeAt, type Edit, type EditorElement, type GroupId } from '../../lib/editorElements'
import { MarkdownRenderer } from '../MarkdownRenderer'
import { ElementDialog, type ArticleOption } from './ElementDialog'

const GROUPS = Object.keys(GROUP_LABELS) as GroupId[]

const TOOL =
  'inline-flex min-h-8 cursor-pointer items-center rounded-[var(--radius-sm)] border border-[var(--border-light)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-alt)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--info)]'

/**
 * The text of the article: a plain text box with a button for every element of the site (bold, small text, headings,
 * links, pictures, videos, galleries, chats …) and a live preview drawn by the site's own renderer.
 */
export function MarkdownEditor({
  value,
  onChange,
  previewValue,
  articles,
  registerFile,
}: {
  value: string
  onChange: (value: string) => void
  /** What the preview draws (the text with the chosen files turned into addresses the browser can open). */
  previewValue: string
  articles: readonly ArticleOption[]
  registerFile: (file: File) => string
}) {
  const textarea = useRef<HTMLTextAreaElement>(null)
  const codeDialogRef = useRef<HTMLDivElement>(null)
  const [group, setGroup] = useState<GroupId>('text')
  const [dialog, setDialog] = useState<{ element: EditorElement; start: number; end: number; initialValues?: Record<string, string> } | null>(null)
  const [codeOpen, setCodeOpen] = useState(false)
  const [selectionToolbar, setSelectionToolbar] = useState(false)
  const [codeCopied, setCodeCopied] = useState(false)
  const [codeCopyNote, setCodeCopyNote] = useState('')
  const [toolbarNote, setToolbarNote] = useState('')

  useEffect(() => {
    if (!codeOpen) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    codeDialogRef.current?.querySelector<HTMLElement>('button')?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCodeOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      previous?.focus()
    }
  }, [codeOpen])

  const visible = useMemo(() => EDITOR_ELEMENTS.filter((element) => element.group === group), [group])

  function selection(): [number, number] {
    const element = textarea.current
    return [element?.selectionStart ?? value.length, element?.selectionEnd ?? value.length]
  }

  function commit(edit: Edit) {
    onChange(edit.value)
    // The textarea is controlled: put the selection back once React has written the new text.
    requestAnimationFrame(() => {
      textarea.current?.focus()
      textarea.current?.setSelectionRange(edit.start, edit.end)
    })
  }

  function run(element: EditorElement) {
    const [start, end] = selection()
    if (element.action.type === 'dialog') {
      setDialog({ element, start, end })
      return
    }
    commit(applyAction(element.action, value, start, end))
  }

  function updateSelectionToolbar() {
    const [start, end] = selection()
    setSelectionToolbar(end > start)
  }

  function wrapSelected(before: string, after: string) {
    const [start, end] = selection()
    commit(applyAction({ type: 'wrap', before, after, placeholder: value.slice(start, end) || 'متن' }, value, start, end))
  }

  function onDoubleClick(event: MouseEvent<HTMLTextAreaElement>) {
    const position = event.currentTarget.selectionStart
    const [start, end] = wordRangeAt(value, position)
    event.currentTarget.setSelectionRange(start, end)
    setSelectionToolbar(end > start)
  }

  async function copySelection() {
    const [start, end] = selection()
    if (end <= start) return
    try {
      await navigator.clipboard.writeText(value.slice(start, end))
      setToolbarNote('متن انتخاب‌شده کپی شد.')
    } catch {
      setToolbarNote('دسترسی به کلیپ‌بورد ممکن نشد؛ از میانبر کپی مرورگر استفاده کنید.')
    }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(value)
      setCodeCopied(true)
      setCodeCopyNote('')
      window.setTimeout(() => setCodeCopied(false), 1500)
    } catch {
      setCodeCopied(false)
      setCodeCopyNote('کپی نشد؛ متن را از کادر انتخاب و کپی کنید.')
    }
  }

  async function cutSelection() {
    const [start, end] = selection()
    if (end <= start) return
    try {
      await navigator.clipboard.writeText(value.slice(start, end))
    } catch {
      setToolbarNote('برش انجام نشد؛ دسترسی به کلیپ‌بورد ممکن نیست.')
      return
    }
    commit(replaceRange(value, start, end, ''))
    setToolbarNote('متن انتخاب‌شده بریده شد.')
  }

  async function pasteSelection() {
    const [start, end] = selection()
    try {
      const pasted = await navigator.clipboard.readText()
      commit(replaceRange(value, start, end, pasted))
      setToolbarNote('متن جایگذاری شد.')
    } catch {
      setToolbarNote('دسترسی به کلیپ‌بورد ممکن نشد؛ از میانبر جایگذاری مرورگر استفاده کنید.')
    }
  }

  async function openLinkDialog() {
    const [start, end] = selection()
    const link = elementById('link')
    if (!link) return
    let clipboardUrl = ''
    try {
      const clipboard = await navigator.clipboard.readText()
      if (/^https?:\/\//.test(clipboard.trim())) clipboardUrl = clipboard.trim()
    } catch {
      // Clipboard access can be denied by the browser.
    }
    setDialog({ element: link, start, end, initialValues: { kind: clipboardUrl ? 'url' : 'url', url: clipboardUrl } })
  }

  return (
    <div className="grid gap-3">
      <div className="grid gap-2 rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface-alt)] p-2">
        <div role="tablist" aria-label="گروه دکمه‌ها" className="flex flex-wrap gap-1">
          {GROUPS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={group === id}
              onClick={() => setGroup(id)}
              className="cursor-pointer rounded-[var(--radius-sm)] border-0 bg-transparent px-3 py-1 text-sm font-semibold text-[var(--text-secondary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--info)] aria-selected:bg-[var(--surface)] aria-selected:text-[var(--text)] aria-selected:shadow-sm"
            >
              {GROUP_LABELS[id]}
            </button>
          ))}
          <button type="button" onClick={() => setCodeOpen(true)} className={`${TOOL} ms-auto`}>
            نمایش کد
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5" role="toolbar" aria-label={GROUP_LABELS[group]}>
          {visible.map((element) => (
            <button key={element.id} type="button" onClick={() => run(element)} title={element.hint} className={TOOL}>
              {element.label}
            </button>
          ))}
        </div>
      </div>

      <div className="relative grid gap-3 lg:grid-cols-2">
        <div className="relative">
          <textarea
            ref={textarea}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onMouseUp={updateSelectionToolbar}
            onKeyUp={updateSelectionToolbar}
            onSelect={updateSelectionToolbar}
            onDoubleClick={onDoubleClick}
            aria-label="متن مقاله"
            spellCheck={false}
            placeholder="متن مقاله را بنویسید… هر دکمهٔ بالا یک المنت را در جایی که مکان‌نما هست می‌گذارد."
            className="min-h-[28rem] w-full resize-y rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface)] p-3 text-sm leading-7 text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--info)]"
            dir="auto"
          />
          {selectionToolbar && (
            <div
              role="toolbar"
              aria-label="عملیات روی متن انتخاب‌شده"
              className="absolute start-3 top-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-wrap gap-1 rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface)] p-1.5 shadow-[var(--shadow-card)]"
            >
                  <button type="button" className={TOOL} onClick={() => void copySelection()} aria-label="کپی متن انتخاب‌شده" title="کپی"><Copy aria-hidden="true" className="size-4" /></button>
                  <button type="button" className={TOOL} onClick={() => void cutSelection()} aria-label="برش متن انتخاب‌شده" title="برش"><Scissors aria-hidden="true" className="size-4" /></button>
                  <button type="button" className={TOOL} onClick={() => void pasteSelection()} aria-label="جایگذاری از کلیپ‌بورد" title="جایگذاری"><Clipboard aria-hidden="true" className="size-4" /></button>
              <button type="button" className={TOOL} onClick={() => {
                const quote = elementById('quote')
                if (quote) run(quote)
                  }} aria-label="تبدیل به نقل‌قول" title="نقل‌قول"><Quote aria-hidden="true" className="size-4" /></button>
                  <button type="button" className={TOOL} onClick={() => wrapSelected('**', '**')} aria-label="پررنگ کردن" title="پررنگ"><b>ب</b></button>
                  <button type="button" className={TOOL} onClick={() => wrapSelected('*', '*')} aria-label="کج کردن" title="کج"><i>ک</i></button>
                  <button type="button" className={TOOL} onClick={() => wrapSelected('~~', '~~')} aria-label="خط‌خورده کردن" title="خط‌خورده"><s>خ</s></button>
                  <button type="button" className={TOOL} onClick={() => wrapSelected('||', '||')} aria-label="سانسور کردن" title="سانسور">سانسور</button>
                  <button type="button" className={TOOL} onClick={() => void openLinkDialog()} aria-label="افزودن لینک" title="لینک"><Link2 aria-hidden="true" className="size-4" /></button>
              <button type="button" className={TOOL} onClick={() => {
                const tooltip = elementById('tooltip')
                if (tooltip) run(tooltip)
                  }} aria-label="افزودن راهنمای واژه" title="راهنمای واژه">راهنما</button>
            </div>
          )}
              {toolbarNote && <p role="status" className="m-0 mt-1 text-xs text-[var(--text-secondary)]">{toolbarNote}</p>}
        </div>
        <div className="blog-scope max-h-[40rem] min-h-[28rem] overflow-auto rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface)] p-4" aria-label="پیش‌نمایش">
          <div className="article-lang" dir="rtl">
            {previewValue.trim() ? <MarkdownRenderer markdown={previewValue} /> : <p className="text-sm text-[var(--text-secondary)]">پیش‌نمایش اینجا می‌آید.</p>}
          </div>
        </div>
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
            commit(replaceRange(value, dialog.start, dialog.end, text))
            setDialog(null)
          }}
        />
      )}
      {codeOpen && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/45 p-4" role="presentation" onMouseDown={() => setCodeOpen(false)}>
          <div
            ref={codeDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="editor-code-dialog-title"
            onKeyDown={(event) => {
              if (event.key !== 'Tab') return
              const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button, [href], input, textarea, select, [tabindex]:not([tabindex="-1"])'))
              if (focusable.length === 0) return
              const first = focusable[0]
              const last = focusable[focusable.length - 1]
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault()
                last.focus()
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault()
                first.focus()
              }
            }}
            dir="rtl"
            onMouseDown={(event) => event.stopPropagation()}
            className="grid max-h-[90vh] w-full max-w-3xl gap-3 rounded-[var(--radius-card)] border border-[var(--border-light)] bg-[var(--surface)] p-4 text-[var(--text)] shadow-[var(--shadow-card)]"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="editor-code-dialog-title" className="m-0 text-base font-bold">کد متن مقاله</h2>
              <button type="button" onClick={() => setCodeOpen(false)} aria-label="بستن" className={TOOL}><X aria-hidden="true" className="size-4" /></button>
            </div>
            <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface-alt)] p-3 text-left text-xs leading-6" dir="ltr">{value}</pre>
            <button type="button" onClick={() => void copyCode()} className={`${TOOL} w-fit`}>
              <Copy aria-hidden="true" className="size-4" />
              {codeCopied ? 'کپی شد' : 'کپی کد'}
            </button>
            {codeCopyNote && <p role="status" className="m-0 text-sm text-[var(--danger)]">{codeCopyNote}</p>}
          </div>
        </div>
      )}
    </div>
  )
}
