import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Upload, X } from 'lucide-react'
import { STICKERS, type EditorElement, type Field, type Values } from '../../lib/editorElements'

export interface ArticleOption {
  /** `/media/slug` or `/books/slug`: what a link to the article starts with. */
  path: string
  title: string
}

const INPUT =
  'w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--info)]'
const BUTTON =
  'inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-sm font-medium text-[var(--text)] hover:bg-[var(--surface-alt)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--info)]'

type DialogAction = Extract<EditorElement['action'], { type: 'dialog' }>

/** The «link» form has a `kind` choice: only the fields of the chosen kind are shown. */
function isVisible(field: Field, values: Values, hasKind: boolean): boolean {
  if (!hasKind) return true
  if (field.name === 'url') return values.kind !== 'article'
  if (field.name === 'article' || field.name === 'heading') return values.kind === 'article'
  return true
}

function isRequired(field: Field, values: Values, hasKind: boolean): boolean {
  if (hasKind && field.name === 'url') return values.kind !== 'article'
  if (hasKind && field.name === 'article') return values.kind === 'article'
  return Boolean(field.required)
}

/**
 * The form of an element that asks for something. Pictures, videos and sounds take an ADDRESS (typed) or a FILE (chosen
 * from the computer; `registerFile` keeps it for the zip and returns the `./name` to write in the text).
 */
export function ElementDialog({
  element,
  initialText,
  initialValues,
  articles,
  registerFile,
  onSubmit,
  onClose,
}: {
  element: EditorElement
  initialText: string
  initialValues?: Values
  articles: readonly ArticleOption[]
  registerFile: (file: File) => string
  onSubmit: (text: string) => void
  onClose: () => void
}) {
  const action = element.action as DialogAction
  const hasKind = action.fields.some((field) => field.name === 'kind')
  const dialogRef = useRef<HTMLDivElement>(null)
  const [values, setValues] = useState<Values>(() =>
    Object.fromEntries(
      action.fields.map((field) => [
        field.name,
        field.name === 'text' && initialText
          ? initialText
          : (initialValues?.[field.name] ?? field.initial ?? (field.type === 'select' ? (field.options?.[0]?.value ?? '') : '')),
      ]),
    ),
  )
  const [error, setError] = useState('')
  const [emojiWarning, setEmojiWarning] = useState('')

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialogRef.current?.querySelector<HTMLElement>('input:not([type=file]), textarea, select, button')?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      previous?.focus()
    }
  }, [onClose])

  const set = (name: string, value: string) => setValues((previous) => ({ ...previous, [name]: value }))
  const fields = useMemo(() => action.fields.filter((field) => isVisible(field, values, hasKind)), [action.fields, values, hasKind])

  function submit(event: FormEvent) {
    event.preventDefault()
    const missing = fields.find((field) => isRequired(field, values, hasKind) && !values[field.name]?.trim())
    if (missing) {
      setError(`«${missing.label}» را پر کنید.`)
      return
    }
    onSubmit(action.build(values))
  }

  function chooseFiles(field: Field, event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length === 0) return
    const names = files.map((file) => registerFile(file))
    if (field.type === 'medias') set(field.name, [values[field.name]?.trim(), ...names].filter(Boolean).join('\n'))
    else set(field.name, names[0])
  }

  function chooseStickers(field: Field, event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length === 0) return
    if (files.some((file) => file.size > 300 * 1024)) {
      setEmojiWarning('یکی از فایل‌ها بیشتر از ۳۰۰ کیلوبایت است؛ برای صفحه بهتر است فایل‌های سبک‌تر استفاده کنید.')
    } else {
      setEmojiWarning('')
    }
    const names = files.map((file) => registerFile(file))
    set(field.name, [values[field.name]?.trim(), ...names].filter(Boolean).join('\n'))
  }

  function renderField(field: Field) {
    const value = values[field.name] ?? ''
    const id = `editor-field-${field.name}`
    if (field.type === 'checkbox') {
      return (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={value === 'true'} onChange={(event) => set(field.name, event.target.checked ? 'true' : '')} />
          {field.label}
        </label>
      )
    }
    return (
      <div className="grid gap-1">
        <label htmlFor={id} className="text-sm font-medium">
          {field.label}
          {isRequired(field, values, hasKind) && <span className="text-[var(--danger)]"> *</span>}
        </label>
        {field.type === 'textarea' && (
          <textarea id={id} rows={4} value={value} placeholder={field.placeholder} onChange={(event) => set(field.name, event.target.value)} className={INPUT} />
        )}
        {(field.type === 'text' || field.type === 'number') && (
          <input
            id={id}
            type={field.type === 'number' ? 'number' : 'text'}
            min={field.type === 'number' ? 1 : undefined}
            value={value}
            placeholder={field.placeholder}
            onChange={(event) => set(field.name, event.target.value)}
            className={INPUT}
          />
        )}
        {field.type === 'select' && (
          <select id={id} value={value} onChange={(event) => set(field.name, event.target.value)} className={INPUT}>
            {field.options?.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        )}
        {field.type === 'article' && (
          <select id={id} value={value} onChange={(event) => set(field.name, event.target.value)} className={INPUT}>
            <option value="">— انتخاب کنید —</option>
            {articles.map((article) => (
              <option key={article.path} value={article.path}>
                {article.title}
              </option>
            ))}
          </select>
        )}
        {field.type === 'emoji' && (
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={field.label}>
            {STICKERS.map((sticker) => (
              <button
                key={sticker}
                type="button"
                role="radio"
                aria-checked={value === sticker}
                onClick={() => set(field.name, sticker)}
                className="size-11 cursor-pointer rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--surface)] text-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--info)] aria-checked:border-[var(--brand)] aria-checked:bg-[var(--surface-alt)]"
              >
                {sticker}
              </button>
            ))}
          </div>
        )}
        {field.type === 'emojis' && (
          <div className="grid gap-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label={field.label}>
              {STICKERS.map((sticker) => (
                <button
                  key={sticker}
                  type="button"
                  aria-label={`افزودن استیکر ${sticker}`}
                  onClick={() => set(field.name, [...value.split('\n').filter(Boolean), sticker].join('\n'))}
                  className="size-11 cursor-pointer rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--surface)] text-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--info)]"
                >
                  {sticker}
                </button>
              ))}
            </div>
            {value && (
              <div className="flex flex-wrap gap-2" aria-label="استیکرهای انتخاب‌شده">
                {value.split('\n').map((sticker, index) => (
                  <span key={`${sticker}-${index}`} className="inline-flex items-center gap-1 rounded-full border border-[var(--border-light)] bg-[var(--surface-alt)] px-2 py-1 text-sm">
                    <span>{sticker.startsWith('./') ? sticker.slice(2) : sticker}</span>
                    <button
                      type="button"
                      aria-label={`حذف استیکر شماره ${index + 1}`}
                      onClick={() => set(field.name, value.split('\n').filter((_item, itemIndex) => itemIndex !== index).join('\n'))}
                      className="rounded-full border-0 bg-transparent p-0.5 text-[var(--text-secondary)] hover:bg-[var(--surface)] focus-visible:outline-2 focus-visible:outline-[var(--info)]"
                    >
                      <X aria-hidden="true" className="size-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <label className={`${BUTTON} w-fit`}>
              <Upload aria-hidden="true" className="size-4" />
              افزودن تصویر استیکر از رایانه
              <input type="file" hidden multiple accept="image/svg+xml,image/png,image/jpeg,image/webp" onChange={(event) => chooseStickers(field, event)} />
            </label>
            {emojiWarning && <p role="alert" className="m-0 text-xs text-[var(--danger)]">{emojiWarning}</p>}
          </div>
        )}
        {(field.type === 'media' || field.type === 'medias') && (
          <>
            {field.type === 'media' ? (
              <input id={id} type="text" dir="ltr" value={value} placeholder="https://… یا یک فایل را از رایانه انتخاب کنید" onChange={(event) => set(field.name, event.target.value)} className={INPUT} />
            ) : (
              <textarea id={id} dir="ltr" rows={4} value={value} placeholder={'هر خط یک آدرس (https://…)\nیا فایل‌هایی را از رایانه اضافه کنید'} onChange={(event) => set(field.name, event.target.value)} className={INPUT} />
            )}
            <label className={`${BUTTON} w-fit`}>
              <Upload aria-hidden="true" className="size-4" />
              {field.type === 'medias' ? 'افزودن فایل‌ها از رایانه' : 'انتخاب فایل از رایانه'}
              <input type="file" hidden multiple={field.type === 'medias'} accept={field.accept} onChange={(event) => chooseFiles(field, event)} />
            </label>
          </>
        )}
        {field.hint && <span className="text-xs text-[var(--text-secondary)]">{field.hint}</span>}
      </div>
    )
  }

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/45 p-4" onClick={onClose} role="presentation">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="element-dialog-title"
        onKeyDown={(event: ReactKeyboardEvent<HTMLDivElement>) => {
          if (event.key !== 'Tab') return
          const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button, [href], input:not([type="hidden"]), textarea, select, [tabindex]:not([tabindex="-1"])'))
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
        onClick={(event) => event.stopPropagation()}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[var(--radius-card)] border border-[var(--border-light)] bg-[var(--surface)] p-5 text-[var(--text)] shadow-[var(--shadow-card)]"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 id="element-dialog-title" className="m-0 text-base font-bold">
            {element.label}
            {element.hint && (
              <span dir="ltr" className="ms-2 text-xs font-normal text-[var(--text-secondary)]">
                {element.hint}
              </span>
            )}
          </h2>
          <button type="button" onClick={onClose} aria-label="بستن" className="cursor-pointer rounded-[var(--radius-sm)] border-0 bg-transparent p-1 hover:bg-[var(--surface-alt)]">
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        <form onSubmit={submit} className="grid gap-4">
          {fields.map((field) => (
            <div key={field.name}>{renderField(field)}</div>
          ))}
          {error && (
            <p role="alert" className="m-0 text-sm text-[var(--danger)]">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button type="submit" className={`${BUTTON} border-[var(--brand)] bg-[var(--brand)] text-[var(--brand-contrast)] hover:bg-[var(--brand)]`}>
              افزودن به متن
            </button>
            <button type="button" onClick={onClose} className={BUTTON}>
              لغو
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}
