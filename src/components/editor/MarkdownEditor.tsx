import { useMemo, useRef, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { EDITOR_ELEMENTS, GROUP_LABELS, applyAction, replaceRange, type Edit, type EditorElement, type GroupId } from '../../lib/editorElements'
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
  const [group, setGroup] = useState<GroupId>('text')
  const [dialog, setDialog] = useState<{ element: EditorElement; start: number; end: number } | null>(null)
  const [preview, setPreview] = useState(true)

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
              className="cursor-pointer rounded-[var(--radius-sm)] border-0 bg-transparent px-3 py-1 text-sm font-semibold text-[var(--text-secondary)] aria-selected:bg-[var(--surface)] aria-selected:text-[var(--text)] aria-selected:shadow-sm"
            >
              {GROUP_LABELS[id]}
            </button>
          ))}
          <button type="button" onClick={() => setPreview((on) => !on)} className={`${TOOL} ms-auto gap-1.5`} aria-pressed={preview}>
            {preview ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
            پیش‌نمایش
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

      <div className={preview ? 'grid gap-3 lg:grid-cols-2' : 'grid'}>
        <textarea
          ref={textarea}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-label="متن مقاله"
          spellCheck={false}
          placeholder="متن مقاله را بنویسید… هر دکمهٔ بالا یک المنت را در جایی که مکان‌نما هست می‌گذارد."
          className="min-h-[28rem] w-full resize-y rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface)] p-3 font-mono text-sm leading-7 text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--info)]"
          dir="auto"
        />
        {preview && (
          <div className="blog-scope max-h-[40rem] min-h-[28rem] overflow-auto rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface)] p-4" aria-label="پیش‌نمایش">
            <div className="article-lang" dir="rtl">
              {previewValue.trim() ? <MarkdownRenderer markdown={previewValue} /> : <p className="text-sm text-[var(--text-secondary)]">پیش‌نمایش اینجا می‌آید.</p>}
            </div>
          </div>
        )}
      </div>

      {dialog && (
        <ElementDialog
          element={dialog.element}
          initialText={value.slice(dialog.start, dialog.end)}
          articles={articles}
          registerFile={registerFile}
          onClose={() => setDialog(null)}
          onSubmit={(text) => {
            commit(replaceRange(value, dialog.start, dialog.end, text))
            setDialog(null)
          }}
        />
      )}
    </div>
  )
}
