import { useMemo, useRef, useState, type MouseEvent } from 'react'
import { Clipboard, Copy, Link2, Quote, Scissors } from 'lucide-react'
import { toast } from 'react-toastify'
import { EDITOR_ELEMENTS, GROUP_LABELS, applyAction, elementById, replaceRange, wordRangeAt, type Edit, type EditorElement, type GroupId } from '../../lib/editorElements'
import { MarkdownRenderer } from '../MarkdownRenderer'
import { ElementDialog, type ArticleOption } from './ElementDialog'
import { Button, Card, IconButton, Modal } from './ui'
import { controlClassName } from './ui.styles'

const GROUPS = Object.keys(GROUP_LABELS) as GroupId[]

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
  const [group, setGroup] = useState<GroupId>('text')
  const [dialog, setDialog] = useState<{ element: EditorElement; start: number; end: number; initialValues?: Record<string, string> } | null>(null)
  const [codeOpen, setCodeOpen] = useState(false)
  const [selectionToolbar, setSelectionToolbar] = useState(false)
  const [codeCopied, setCodeCopied] = useState(false)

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
      toast.success('متن انتخاب‌شده کپی شد.')
    } catch {
      toast.error('دسترسی به کلیپ‌بورد ممکن نشد؛ از میانبر کپی مرورگر استفاده کنید.')
    }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(value)
      setCodeCopied(true)
      toast.success('کد متن مقاله کپی شد.')
      window.setTimeout(() => setCodeCopied(false), 1500)
    } catch {
      setCodeCopied(false)
      toast.error('کپی نشد؛ متن را از کادر انتخاب و کپی کنید.')
    }
  }

  async function cutSelection() {
    const [start, end] = selection()
    if (end <= start) return
    try {
      await navigator.clipboard.writeText(value.slice(start, end))
    } catch {
      toast.error('برش انجام نشد؛ دسترسی به کلیپ‌بورد ممکن نیست.')
      return
    }
    commit(replaceRange(value, start, end, ''))
    toast.success('متن انتخاب‌شده بریده شد.')
  }

  async function pasteSelection() {
    const [start, end] = selection()
    try {
      const pasted = await navigator.clipboard.readText()
      commit(replaceRange(value, start, end, pasted))
      toast.success('متن جایگذاری شد.')
    } catch {
      toast.error('دسترسی به کلیپ‌بورد ممکن نشد؛ از میانبر جایگذاری مرورگر استفاده کنید.')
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
            <Button
              key={id}
              type="button"
              variant={group === id ? 'secondary' : 'ghost'}
              size="sm"
              role="tab"
              aria-selected={group === id}
              onClick={() => setGroup(id)}
              className="min-h-10"
            >
              {GROUP_LABELS[id]}
            </Button>
          ))}
          <Button type="button" variant="secondary" size="sm" onClick={() => setCodeOpen(true)} className="ms-auto">
            نمایش کد
          </Button>
        </div>
        <div className="flex flex-wrap gap-1.5" role="toolbar" aria-label={GROUP_LABELS[group]}>
          {visible.map((element) => (
            <Button key={element.id} type="button" size="sm" onClick={() => run(element)} title={element.hint}>
              {element.label}
            </Button>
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
            className={`${controlClassName} min-h-[28rem] resize-y p-3 font-mono leading-7`}
            dir="auto"
          />
          {selectionToolbar && (
            <div
              role="toolbar"
              aria-label="عملیات روی متن انتخاب‌شده"
              className="absolute start-3 top-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-wrap gap-1 rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface)] p-1.5 shadow-[var(--shadow-card)]"
            >
                  <IconButton label="کپی متن انتخاب‌شده" onClick={() => void copySelection()}><Copy aria-hidden="true" className="size-4" /></IconButton>
                  <IconButton label="برش متن انتخاب‌شده" onClick={() => void cutSelection()}><Scissors aria-hidden="true" className="size-4" /></IconButton>
                  <IconButton label="جایگذاری از کلیپ‌بورد" onClick={() => void pasteSelection()}><Clipboard aria-hidden="true" className="size-4" /></IconButton>
                  <IconButton label="تبدیل به نقل‌قول" onClick={() => {
                const quote = elementById('quote')
                if (quote) run(quote)
                  }}><Quote aria-hidden="true" className="size-4" /></IconButton>
                  <Button variant="ghost" size="sm" onClick={() => wrapSelected('**', '**')} aria-label="پررنگ کردن"><b>ب</b></Button>
                  <Button variant="ghost" size="sm" onClick={() => wrapSelected('*', '*')} aria-label="کج کردن"><i>ک</i></Button>
                  <Button variant="ghost" size="sm" onClick={() => wrapSelected('~~', '~~')} aria-label="خط‌خورده کردن"><s>خ</s></Button>
                  <Button variant="ghost" size="sm" onClick={() => wrapSelected('||', '||')}>سانسور</Button>
                  <IconButton label="افزودن لینک" onClick={() => void openLinkDialog()}><Link2 aria-hidden="true" className="size-4" /></IconButton>
                  <Button variant="ghost" size="sm" onClick={() => {
                const tooltip = elementById('tooltip')
                if (tooltip) run(tooltip)
                  }}>راهنما</Button>
            </div>
          )}
        </div>
        <Card className="blog-scope max-h-[40rem] min-h-[28rem] overflow-auto p-4" aria-label="پیش‌نمایش">
          <div className="article-lang" dir="rtl">
            {previewValue.trim() ? <MarkdownRenderer markdown={previewValue} /> : <p className="text-sm text-[var(--text-secondary)]">پیش‌نمایش اینجا می‌آید.</p>}
          </div>
        </Card>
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
      <Modal title="کد متن مقاله" open={codeOpen} onClose={() => setCodeOpen(false)} className="max-w-3xl">
        <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface-alt)] p-3 text-left text-xs leading-6" dir="ltr">{value}</pre>
        <div className="mt-3 grid justify-items-start gap-2">
          <Button type="button" icon={<Copy aria-hidden="true" className="size-4" />} onClick={() => void copyCode()}>
            {codeCopied ? 'کپی شد' : 'کپی کد'}
          </Button>
        </div>
      </Modal>
    </div>
  )
}
