import { useMemo, useState, type ChangeEvent, type FormEvent, type MouseEvent } from 'react'
import { Upload, X } from 'lucide-react'
import { STICKERS, type Edit, type EditorElement, type Field, type Values } from '../../lib/editorElements'
import { Button, Field as FormField, IconButton, Modal } from './ui'
import { checkboxClassName, controlClassName } from './ui.styles'
import { normalizeDoubleClickSelection } from './textSelection'
import { EditorSelectionToolbar } from './EditorSelectionToolbar'

export interface ArticleOption {
  /** `/media/slug` or `/books/slug`: what a link to the article starts with. */
  path: string
  title: string
}

type DialogAction = Extract<EditorElement['action'], { type: 'dialog' }>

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
  const [toolbarField, setToolbarField] = useState('')
  const [toolbarTextarea, setToolbarTextarea] = useState<HTMLTextAreaElement | null>(null)
  const [toolbarSelection, setToolbarSelection] = useState<[number, number]>([0, 0])
  const [toolbarSelectionRevision, setToolbarSelectionRevision] = useState(0)
  const fields = useMemo(() => action.fields.filter((field) => isVisible(field, values, hasKind)), [action.fields, values, hasKind])

  const set = (name: string, value: string) => setValues((previous) => ({ ...previous, [name]: value }))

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
    const names = files.map(registerFile)
    if (field.type === 'medias') set(field.name, [values[field.name]?.trim(), ...names].filter(Boolean).join('\n'))
    else set(field.name, names[0])
  }

  function chooseStickers(field: Field, event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length === 0) return
    setEmojiWarning(
      files.some((file) => file.size > 300 * 1024)
        ? 'یکی از فایل‌ها بیشتر از ۳۰۰ کیلوبایت است؛ برای صفحه بهتر است فایل‌های سبک‌تر استفاده کنید.'
        : '',
    )
    set(field.name, [values[field.name]?.trim(), ...files.map(registerFile)].filter(Boolean).join('\n'))
  }

  function openFilePicker(event: MouseEvent<HTMLButtonElement>) {
    event.currentTarget.parentElement?.querySelector<HTMLInputElement>('input[type="file"]')?.click()
  }

  function renderField(field: Field) {
    const value = values[field.name] ?? ''
    const id = `editor-field-${field.name}`
    const required = isRequired(field, values, hasKind)
    if (field.type === 'checkbox') {
      return (
        <FormField key={field.name} label={field.label} htmlFor={id} required={required}>
          <input id={id} type="checkbox" checked={value === 'true'} onChange={(event) => set(field.name, event.target.checked ? 'true' : '')} className={checkboxClassName} />
        </FormField>
      )
    }

    return (
      <FormField key={field.name} label={field.label} htmlFor={id} hint={field.hint} required={required}>
        {field.type === 'textarea' && (
          <textarea
            id={id}
            rows={4}
            value={value}
            placeholder={field.placeholder}
            onFocus={(event) => { setToolbarField(field.name); setToolbarTextarea(event.currentTarget) }}
            onSelect={(event) => {
              const target = event.currentTarget
              setToolbarSelectionRevision((revision) => revision + 1)
              setToolbarSelection([target.selectionStart, target.selectionEnd])
            }}
            onKeyUp={(event) => {
              const target = event.currentTarget
              setToolbarSelectionRevision((revision) => revision + 1)
              setToolbarSelection([target.selectionStart, target.selectionEnd])
            }}
            onChange={(event) => set(field.name, event.target.value)}
            className={controlClassName}
          />
        )}
        {(field.type === 'text' || field.type === 'number') && (
          <input
            id={id}
            type={field.type === 'number' ? 'number' : 'text'}
            min={field.type === 'number' ? 1 : undefined}
            value={value}
            placeholder={field.placeholder}
            onChange={(event) => set(field.name, event.target.value)}
            className={controlClassName}
          />
        )}
        {field.type === 'select' && (
          <select id={id} value={value} onChange={(event) => set(field.name, event.target.value)} className={controlClassName}>
            {field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        )}
        {field.type === 'article' && (
          <select id={id} value={value} onChange={(event) => set(field.name, event.target.value)} className={controlClassName}>
            <option value="">— انتخاب کنید —</option>
            {articles.map((article) => <option key={article.path} value={article.path}>{article.title}</option>)}
          </select>
        )}
        {field.type === 'emoji' && (
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={field.label}>
            {STICKERS.map((sticker) => (
              <Button
                key={sticker}
                type="button"
                role="radio"
                aria-checked={value === sticker}
                onClick={() => set(field.name, sticker)}
                className="size-11 px-0 text-2xl aria-checked:border-[var(--brand)] aria-checked:bg-[var(--surface-alt)]"
              >
                {sticker}
              </Button>
            ))}
          </div>
        )}
        {field.type === 'emojis' && (
          <div className="grid gap-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label={field.label}>
              {STICKERS.map((sticker) => (
                <Button key={sticker} type="button" aria-label={`افزودن استیکر ${sticker}`} onClick={() => set(field.name, [...value.split('\n').filter(Boolean), sticker].join('\n'))} className="size-11 px-0 text-2xl">
                  {sticker}
                </Button>
              ))}
            </div>
            {value && (
              <div className="flex flex-wrap gap-2" aria-label="استیکرهای انتخاب‌شده">
                {value.split('\n').map((sticker, index) => (
                  <span key={`${sticker}-${index}`} className="inline-flex items-center gap-1 rounded-full border border-[var(--border-light)] bg-[var(--surface-alt)] px-2 py-1 text-sm">
                    <span>{sticker.startsWith('./') ? sticker.slice(2) : sticker}</span>
                    <IconButton label={`حذف استیکر شماره ${index + 1}`} onClick={() => set(field.name, value.split('\n').filter((_item, itemIndex) => itemIndex !== index).join('\n'))} className="size-8 min-h-8">
                      <X aria-hidden="true" className="size-3.5" />
                    </IconButton>
                  </span>
                ))}
              </div>
            )}
            <div className="grid justify-items-start gap-2">
              <Button type="button" icon={<Upload aria-hidden="true" className="size-4" />} onClick={openFilePicker}>
                افزودن تصویر استیکر از رایانه
              </Button>
              <input type="file" hidden multiple accept="image/svg+xml,image/png,image/jpeg,image/webp" onChange={(event) => chooseStickers(field, event)} />
            </div>
            {emojiWarning && <p role="alert" className="m-0 text-xs text-[var(--danger)]">{emojiWarning}</p>}
          </div>
        )}
        {(field.type === 'media' || field.type === 'medias') && (
          <>
            {field.type === 'media' ? (
              <input id={id} type="text" dir="ltr" value={value} placeholder="https://… یا یک فایل را از رایانه انتخاب کنید" onChange={(event) => set(field.name, event.target.value)} className={controlClassName} />
            ) : (
              <textarea id={id} dir="ltr" rows={4} value={value} placeholder={'هر خط یک آدرس (https://…)\nیا فایل‌هایی را از رایانه اضافه کنید'} onChange={(event) => set(field.name, event.target.value)} className={controlClassName} />
            )}
            <div className="grid justify-items-start gap-2">
              <Button type="button" icon={<Upload aria-hidden="true" className="size-4" />} onClick={openFilePicker}>
                {field.type === 'medias' ? 'افزودن فایل‌ها از رایانه' : 'انتخاب فایل از رایانه'}
              </Button>
              <input type="file" hidden multiple={field.type === 'medias'} accept={field.accept} onChange={(event) => chooseFiles(field, event)} />
            </div>
          </>
        )}
      </FormField>
    )
  }

  return (
    <Modal title={element.label} onClose={onClose} className="max-w-lg">
      {element.hint && <p dir="ltr" className="mb-4 mt-0 text-xs text-[var(--text-secondary)]">{element.hint}</p>}
      <form onSubmit={submit} onDoubleClickCapture={(event) => normalizeDoubleClickSelection(event.target)} className="grid gap-4">
        {fields.map(renderField)}
        {toolbarTextarea && toolbarField && (
          <EditorSelectionToolbar
            textarea={toolbarTextarea}
            selection={toolbarSelection}
            selectionRevision={toolbarSelectionRevision}
            articles={articles}
            onReplace={(edit: Edit) => set(toolbarField, edit.value)}
          />
        )}
        {error && <p role="alert" className="m-0 text-sm text-[var(--danger)]">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary">افزودن به متن</Button>
          <Button type="button" onClick={onClose}>لغو</Button>
        </div>
      </form>
    </Modal>
  )
}
