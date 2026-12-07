import { useMemo, useState, type ChangeEvent, type FormEvent, type MouseEvent } from 'react'
import { AlertTriangle, Minus, Plus, Search, Upload, X } from 'lucide-react'
import { STICKERS, type Edit, type EditorElement, type Field, type Values } from '../../lib/editorElements'
import { Button, Field as FormField, IconButton, Modal } from './ui'
import { checkboxClassName, controlClassName } from './ui.styles'
import { normalizeDoubleClickSelection } from './textSelection'
import { EditorSelectionToolbar } from './EditorSelectionToolbar'
import { emojiFiles, runtimeEmojiUrl } from '../../lib/emojiRegistry'

export interface ArticleOption {
  /** `/media/slug` or `/books/slug`: what a link to the article starts with. */
  path: string
  title: string
  collection?: 'media' | 'books'
  slug?: string
}

export interface StickerRegistration {
  fileName: string
  url: string
}

interface NewSticker {
  key: string
  file: File
  url: string
  fileName: string
  warnings: string[]
  dimensionWarning: boolean
  keyError?: string
}

type DialogAction = Extract<EditorElement['action'], { type: 'dialog' }>

const stickerUrls = import.meta.glob('../../emojis/*.{svg,png,jpg,jpeg,webp,gif}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>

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
  registerSticker,
  replaceSticker,
  unregisterSticker,
  onSubmit,
  onClose,
}: {
  element: EditorElement
  initialText: string
  initialValues?: Values
  articles: readonly ArticleOption[]
  registerFile: (file: File) => string
  registerSticker: (key: string, file: File) => StickerRegistration
  replaceSticker: (oldKey: string, key: string, file: File) => StickerRegistration
  unregisterSticker: (key: string) => void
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
  const [stickerSearch, setStickerSearch] = useState('')
  const [stickerCounts, setStickerCounts] = useState<Record<string, number>>({})
  const [stickerSequence, setStickerSequence] = useState<string[]>([])
  const [newStickers, setNewStickers] = useState<NewSticker[]>([])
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

  function stickerKeyValid(key: string): boolean {
    if (!key || /[\s{}]/u.test(key)) return false
    if (/^[a-z0-9_-]+$/u.test(key)) return true
    return !/[A-Za-z0-9]/u.test(key)
  }

  function stickerWarnings(file: File): string[] {
    const raster = /^image\/(png|jpeg|webp|gif)$/i.test(file.type)
    const warnings: string[] = []
    if (!raster && file.size > 30 * 1024) warnings.push('این SVG سنگین است؛ فشرده‌سازی آن صفحه را سبکتر می‌کند.')
    if (raster && file.size > 60 * 1024) warnings.push('این تصویر بزرگ است؛ برای سرعت صفحه بهتر است زیر ۶۰ کیلوبایت باشد.')
    if (file.size > 300 * 1024) warnings.push('فایل بیشتر از ۳۰۰ کیلوبایت است؛ حجم آن باعث کندشدن صفحات می‌شود؛ پیشنهاد: فشرده‌سازی یا تغییر اندازه.')
    return warnings
  }

  function chooseStickers(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length === 0) return
    setNewStickers((previous) => {
      const next = [...previous]
      files.forEach((file, index) => {
        const stem = file.name.replace(/\.[^.]+$/, '').toLocaleLowerCase('en-US').replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
        let key = stem || `sticker-${previous.length + index + 1}`
        const used = new Set([...STICKERS, ...next.map((item) => item.key)])
        let suffix = 2
        const base = key
        while (used.has(key)) key = `${base}-${suffix++}`
        const url = URL.createObjectURL(file)
        const registration = registerSticker(key, file)
        const warnings = stickerWarnings(file)
        next.push({ key, file, url, fileName: registration.fileName, warnings, dimensionWarning: false })
        if (/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) {
          const image = new Image()
          image.onload = () => {
            if (image.naturalWidth > 256 || image.naturalHeight > 256) {
              setNewStickers((current) => current.map((item) => item.url === url ? { ...item, dimensionWarning: true } : item))
            }
          }
          image.src = url
        }
      })
      return next
    })
  }

  function updateStickerCount(field: Field, key: string, delta: number) {
    const count = stickerCounts[key] ?? 0
    const nextCount = Math.min(30 - stickerSequence.length + count, Math.max(0, count + delta))
    if (nextCount === count) return
    setStickerCounts((previous) => ({ ...previous, [key]: nextCount }))
    const next = [...stickerSequence]
    if (delta > 0) next.push(key)
    else {
      const last = next.lastIndexOf(key)
      if (last >= 0) next.splice(last, 1)
    }
    setStickerSequence(next)
    set(field.name, next.map((item) => stickerKeyValid(item) ? (item.match(/^[a-z0-9_-]+$/u) ? `{${item}}` : item) : item).join(''))
  }

  function updateNewStickerKey(field: Field, itemIndex: number, newKey: string) {
    setNewStickers((previous) => {
      const item = previous[itemIndex]
      if (!item) return previous
      const used = new Set([...STICKERS, ...previous.filter((_entry, index) => index !== itemIndex).map((entry) => entry.key)])
      if (!stickerKeyValid(newKey)) {
        return previous.map((entry, index) => index === itemIndex ? { ...entry, keyError: 'کلید نباید فاصله یا آکولاد داشته باشد.' } : entry)
      }
      if (used.has(newKey)) {
        return previous.map((entry, index) => index === itemIndex ? { ...entry, keyError: 'این کلید تکراری است؛ کلید دیگری انتخاب کنید.' } : entry)
      }
      URL.revokeObjectURL(item.url)
      const registration = replaceSticker(item.key, newKey, item.file)
      const oldSequenceKey = item.key
      setStickerCounts((counts) => {
        const count = counts[oldSequenceKey] ?? 0
        if (!count) return counts
        return { ...counts, [oldSequenceKey]: 0, [newKey]: count }
      })
      setStickerSequence((sequence) => {
        const next = sequence.map((key) => key === oldSequenceKey ? newKey : key)
        set(field.name, next.map((key) => /^[a-z0-9_-]+$/u.test(key) ? `{${key}}` : key).join(''))
        return next
      })
      return previous.map((entry, index) => index === itemIndex
        ? { ...entry, key: newKey, keyError: undefined, fileName: registration.fileName, url: registration.url }
        : entry)
    })
  }

  function removeNewSticker(field: Field, itemIndex: number) {
    setNewStickers((previous) => {
      const item = previous[itemIndex]
      if (!item) return previous
      unregisterSticker(item.key)
      const nextSequence = stickerSequence.filter((key) => key !== item.key)
      setStickerSequence(nextSequence)
      set(field.name, nextSequence.map((key) => /^[a-z0-9_-]+$/u.test(key) ? `{${key}}` : key).join(''))
      setStickerCounts((counts) => {
        const next = { ...counts }
        delete next[item.key]
        return next
      })
      URL.revokeObjectURL(item.url)
      return previous.filter((_entry, index) => index !== itemIndex)
    })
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
            <label className="flex min-h-11 items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface)] px-3">
              <Search aria-hidden="true" className="size-4 shrink-0 text-[var(--text-secondary)]" />
              <input
                type="search"
                value={stickerSearch}
                onChange={(event) => setStickerSearch(event.target.value)}
                placeholder="جست‌وجوی استیکر"
                className="min-w-0 flex-1 border-0 bg-transparent outline-none"
                aria-label="جست‌وجوی استیکر"
              />
            </label>
            <div className="grid max-h-72 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-5" role="group" aria-label={field.label}>
              {[...STICKERS, ...newStickers.map((item) => item.key)]
                .filter((key, index, keys) => keys.indexOf(key) === index)
                .filter((key) => key.includes(stickerSearch.trim()) || stickerSearch.trim() === '')
                .map((key) => {
                  const count = stickerCounts[key] ?? 0
                  const file = emojiFiles[key]
                  const runtimeUrl = runtimeEmojiUrl(key)
                  const newItem = newStickers.find((item) => item.key === key)
                  const imageUrl = runtimeUrl ?? (file ? stickerUrls[`../../emojis/${file}`] : newItem?.url)
                  return (
                    <div key={key} className="grid min-w-0 grid-cols-[40px_minmax(24px,1fr)_40px] items-center gap-1 rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface-alt)] p-1">
                      <IconButton
                        label={`کم کردن ${key}`}
                        onClick={() => updateStickerCount(field, key, -1)}
                        disabled={count === 0}
                        className="size-10 min-h-10 p-0"
                      >
                        <Minus aria-hidden="true" className="size-4" />
                      </IconButton>
                      <button
                        type="button"
                        aria-label={`استیکر ${key}، تعداد ${count}`}
                        onClick={() => updateStickerCount(field, key, 1)}
                        className="grid min-h-10 min-w-0 place-items-center rounded-[var(--radius-sm)] px-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--info)]"
                      >
                        {imageUrl ? <img src={imageUrl} alt="" className="size-9 object-contain" /> : <span className="text-xl">{key}</span>}
                        <span className="mt-1 text-xs leading-none" dir="ltr">{count}</span>
                      </button>
                      <IconButton
                        label={`افزودن ${key}`}
                        onClick={() => updateStickerCount(field, key, 1)}
                        disabled={stickerSequence.length >= 30}
                        className="size-10 min-h-10 p-0"
                      >
                        <Plus aria-hidden="true" className="size-4" />
                      </IconButton>
                    </div>
                  )
                })}
            </div>
            <div className="grid gap-2 rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface)] p-3">
              <div className="flex items-center justify-between gap-2 text-sm">
                <strong>پیش‌نمایش ترتیب</strong>
                <span dir="ltr">{stickerSequence.length} / ۳۰</span>
              </div>
              <div className="flex min-h-12 flex-wrap items-center gap-1 rounded-[var(--radius-md)] bg-[var(--surface-alt)] p-2" aria-label="استیکرهای انتخاب‌شده">
                {stickerSequence.length === 0
                  ? <span className="text-xs text-[var(--text-secondary)]">هنوز استیکری انتخاب نشده است.</span>
                  : stickerSequence.map((key, index) => (
                      <span key={`${key}-${index}`} className="grid size-10 place-items-center">
                        {runtimeEmojiUrl(key) || (emojiFiles[key] ? stickerUrls[`../../emojis/${emojiFiles[key]}`] : null)
                          ? <img src={runtimeEmojiUrl(key) ?? stickerUrls[`../../emojis/${emojiFiles[key]}`]} alt="" className="size-9 object-contain" />
                          : <span>{key}</span>}
                      </span>
                    ))}
              </div>
              {stickerSequence.length >= 30 && <p role="status" className="m-0 text-xs text-[var(--danger)]">حداکثر ۳۰ استیکر قابل درج است.</p>}
            </div>
            <div className="grid gap-3 border-t border-[var(--border-light)] pt-3">
              <strong className="text-sm">افزودن استیکر جدید</strong>
              <label className="grid min-h-11 cursor-pointer place-items-center rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold">
                <span className="inline-flex items-center gap-2"><Upload aria-hidden="true" className="size-4" />چند فایل انتخاب کنید</span>
                <input type="file" hidden multiple accept="image/svg+xml,image/png,image/jpeg,image/webp,image/gif" onChange={chooseStickers} />
              </label>
              {newStickers.map((item, index) => (
                <div key={`${item.fileName}-${index}`} className="grid gap-2 rounded-[var(--radius-md)] border border-[var(--border-light)] p-3 sm:grid-cols-[72px_minmax(0,1fr)_40px]">
                  <img src={item.url} alt="" className="size-16 justify-self-center object-contain" />
                  <div className="min-w-0 grid gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span dir="ltr" className="min-w-0 break-all">{item.file.name}</span>
                      <span dir="ltr">{Math.max(1, Math.ceil(item.file.size / 1024)).toLocaleString('fa-IR')} کیلوبایت</span>
                    </div>
                    <label className="grid gap-1 text-xs">
                      کلید استیکر
                      <input
                        value={item.key}
                        onChange={(event) => updateNewStickerKey(field, index, event.target.value)}
                        className={controlClassName}
                        dir="ltr"
                        aria-invalid={Boolean(item.keyError)}
                      />
                    </label>
                    {item.keyError && <p role="alert" className="m-0 text-xs text-[var(--danger)]">{item.keyError}</p>}
                    {item.warnings.map((warning) => (
                      <p key={warning} role="status" className="m-0 inline-flex items-start gap-1 text-xs text-[var(--danger)]">
                        <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />{warning}
                      </p>
                    ))}
                    {item.dimensionWarning && (
                      <p role="status" className="m-0 inline-flex items-start gap-1 text-xs text-[var(--danger)]">
                        <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />تصویر بیشتر از ۲۵۶×۲۵۶ پیکسل است؛ تغییر اندازه آن حجم و کندی صفحه را کم می‌کند.
                      </p>
                    )}
                  </div>
                  <IconButton label={`حذف استیکر ${item.key}`} onClick={() => removeNewSticker(field, index)} className="size-10 min-h-10 self-start p-0">
                    <X aria-hidden="true" className="size-4" />
                  </IconButton>
                </div>
              ))}
            </div>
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
