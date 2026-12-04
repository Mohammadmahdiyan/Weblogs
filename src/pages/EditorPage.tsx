import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Check, Copy, Download, Folder, FolderPlus, Lock, Pencil, Trash2, X } from 'lucide-react'
import { siteCollections, type CollectionId } from '../lib/collections'
import {
  articleDirectory,
  articleExists,
  buildMarkdown,
  childFolders,
  emptySettings,
  exportEntries,
  isValidSegment,
  normalizeSegment,
  safeFileName,
  zipFileName,
  type ArticleSettings,
} from '../lib/editorDoc'
import { createZip } from '../lib/zip'
import { MarkdownEditor } from '../components/editor/MarkdownEditor'
import type { ArticleOption } from '../components/editor/ElementDialog'

/** Everything typed so far; kept in the browser, so a reload does not lose the text (chosen files are not kept). */
interface Draft {
  step: 1 | 2 | 3 | 4
  collection: CollectionId | ''
  /** Folders below the collection, down to where the article folder goes. */
  path: string[]
  /** Folders made here with «پوشهٔ جدید», as `collection/a/b` (they do not exist in the project yet). */
  created: string[]
  /** The article's own folder (it holds `index.md`). */
  folder: string
  settings: ArticleSettings
  body: string
}

const DRAFT_KEY = 'md-editor-draft'

const STEP_TITLES = ['مسیر', 'تنظیمات', 'نوشتن', 'خروجی'] as const

const initialDraft = (): Draft => ({ step: 1, collection: '', path: [], created: [], folder: '', settings: emptySettings(), body: '' })

function loadDraft(): Draft {
  try {
    const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as Partial<Draft> | null
    if (!saved || typeof saved !== 'object') return initialDraft()
    return { ...initialDraft(), ...saved, settings: { ...emptySettings(), ...saved.settings } }
  } catch {
    return initialDraft()
  }
}

const COLLECTION_LABELS: Record<CollectionId, string> = { media: 'وبلاگ (media)', books: 'کتاب‌ها (books)' }

const FIELD =
  'w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--info)]'
const BUTTON =
  'inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[var(--text)] hover:bg-[var(--surface-alt)] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--info)]'
const PRIMARY = `${BUTTON} !border-[var(--brand)] !bg-[var(--brand)] !text-[var(--brand-contrast)]`
const ICON_BUTTON =
  'inline-flex size-8 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border-0 bg-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-alt)] hover:text-[var(--text)]'

/** Replaces the folder `from` (`media/a/b`) by `to` in a list of such keys, for the folders inside it as well. */
const renamePrefix = (keys: readonly string[], from: string, to: string): string[] =>
  keys.map((key) => (key === from ? to : key.startsWith(`${from}/`) ? `${to}${key.slice(from.length)}` : key))

export function EditorPage() {
  const [draft, setDraft] = useState<Draft>(loadDraft)
  const [renaming, setRenaming] = useState<{ key: string; value: string } | null>(null)
  const [renameError, setRenameError] = useState('')
  const [tagText, setTagText] = useState('')
  const [assets, setAssets] = useState<Record<string, { file: File; url: string }>>({})
  const assetsRef = useRef(assets)
  const [exportNote, setExportNote] = useState('')

  useEffect(() => {
    document.title = 'ساخت مقالهٔ جدید (md)'
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
    } catch {
      // Private mode: the draft just is not kept.
    }
  }, [draft])

  useEffect(
    () => () => {
      for (const asset of Object.values(assetsRef.current)) URL.revokeObjectURL(asset.url)
    },
    [],
  )

  const update = (changes: Partial<Draft>) => setDraft((previous) => ({ ...previous, ...changes }))
  const updateSettings = (changes: Partial<ArticleSettings>) => setDraft((previous) => ({ ...previous, settings: { ...previous.settings, ...changes } }))

  // ───────────── files that go next to index.md
  function putAsset(name: string, file: File) {
    const old = assetsRef.current[name]
    if (old) URL.revokeObjectURL(old.url)
    assetsRef.current = { ...assetsRef.current, [name]: { file, url: URL.createObjectURL(file) } }
    setAssets(assetsRef.current)
  }
  function removeAsset(name: string) {
    const old = assetsRef.current[name]
    if (old) URL.revokeObjectURL(old.url)
    const { [name]: removed, ...rest } = assetsRef.current
    void removed
    assetsRef.current = rest
    setAssets(rest)
  }
  /** A file chosen in a form: kept for the zip, and the `./name` to write in the text is returned. */
  function registerFile(file: File): string {
    const name = safeFileName(file.name, new Set(Object.keys(assetsRef.current)))
    putAsset(name, file)
    return `./${name}`
  }
  const coverName = Object.keys(assets).find((name) => /^cover\.[a-z0-9]+$/.test(name))
  function chooseCover(file: File | undefined) {
    if (coverName) removeAsset(coverName)
    if (!file) return
    const extension = safeFileName(file.name).replace(/^.*(?=\.[a-z0-9]+$)/, '') || '.jpg'
    putAsset(`cover${extension}`, file)
  }

  // ───────────── the folders
  const collection = draft.collection
  const slugs = useMemo(() => (collection ? siteCollections[collection].items.map((item) => item.slug) : []), [collection])
  const currentKey = [collection, ...draft.path].join('/')
  const existingHere = collection ? childFolders(slugs, draft.path) : []
  const createdHere = draft.created
    .filter((key) => key.slice(0, key.lastIndexOf('/')) === currentKey)
    .map((key) => key.slice(key.lastIndexOf('/') + 1))
  const foldersHere = [...new Set([...existingHere, ...createdHere])].sort((first, second) => first.localeCompare(second))

  function addFolder() {
    let name = 'new-folder'
    for (let counter = 2; foldersHere.includes(name); counter += 1) name = `new-folder-${counter}`
    update({ created: [...draft.created, `${currentKey}/${name}`] })
    setRenaming({ key: `${currentKey}/${name}`, value: name })
    setRenameError('')
  }

  function commitRename() {
    if (!renaming) return
    const oldName = renaming.key.slice(renaming.key.lastIndexOf('/') + 1)
    const newName = normalizeSegment(renaming.value)
    if (!newName) {
      setRenameError('نام پوشه باید فقط از حرف‌های انگلیسی کوچک، عدد، - و _ باشد.')
      return
    }
    if (newName !== oldName && foldersHere.includes(newName)) {
      setRenameError('پوشه‌ای با این نام همین‌جا هست.')
      return
    }
    const newKey = `${renaming.key.slice(0, renaming.key.lastIndexOf('/'))}/${newName}`
    const renamedPath = renamePrefix([[collection, ...draft.path].join('/')], renaming.key, newKey)[0].split('/').slice(1)
    update({ created: renamePrefix(draft.created, renaming.key, newKey), path: renamedPath })
    setRenaming(null)
    setRenameError('')
  }

  function removeFolder(name: string) {
    const key = `${currentKey}/${name}`
    update({ created: draft.created.filter((item) => item !== key && !item.startsWith(`${key}/`)) })
  }

  function goTo(depth: number) {
    update({ path: draft.path.slice(0, depth) })
  }

  const folderValid = isValidSegment(draft.folder)
  const overwrites = collection && folderValid ? articleExists(slugs, draft.path, draft.folder) : false
  const titleValid = draft.settings.title.trim().length > 0
  const canNext = draft.step === 1 ? Boolean(collection) && folderValid : draft.step === 2 ? titleValid : true

  // ───────────── the text, the zip
  const markdown = useMemo(() => buildMarkdown(draft.settings, draft.body), [draft.settings, draft.body])
  const previewBody = useMemo(() => {
    let text = draft.body
    for (const name of Object.keys(assets).sort((first, second) => second.length - first.length)) {
      const pattern = new RegExp(`\\./${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9._-])`, 'g')
      text = text.replace(pattern, () => assets[name].url)
    }
    return text
  }, [draft.body, assets])

  const usedAssets = Object.keys(assets).filter((name) => name === coverName || markdown.includes(`./${name}`))
  const missingFiles = useMemo(() => {
    const referenced = new Set<string>()
    for (const found of markdown.matchAll(/\.\/([A-Za-z0-9_-]+\.[A-Za-z0-9]+)/g)) referenced.add(found[1])
    return [...referenced].filter((name) => !assets[name])
  }, [markdown, assets])
  const directory = collection ? articleDirectory({ collection, path: draft.path, folder: draft.folder }) : ''

  async function download() {
    if (!collection) return
    setExportNote('')
    try {
      const files = await Promise.all(
        usedAssets.map(async (name) => ({ name, data: new Uint8Array(await assets[name].file.arrayBuffer()) })),
      )
      const zip = createZip(exportEntries({ collection, path: draft.path, folder: draft.folder, markdown, assets: files }))
      const url = URL.createObjectURL(new Blob([zip as BlobPart], { type: 'application/zip' }))
      const link = document.createElement('a')
      link.href = url
      link.download = zipFileName(draft.folder)
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
      setExportNote(`${zipFileName(draft.folder)} ساخته شد.`)
    } catch (error) {
      console.error('Making the zip failed:', error)
      setExportNote('ساختن فایل zip با شکست مواجه شد. دلیلش در کنسول مرورگر نوشته شده است.')
    }
  }

  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(markdown)
      setExportNote('متن index.md کپی شد.')
    } catch {
      setExportNote('کپی ممکن نشد؛ متن را از کادر پایین کپی کنید.')
    }
  }

  function startOver() {
    for (const name of Object.keys(assetsRef.current)) URL.revokeObjectURL(assetsRef.current[name].url)
    assetsRef.current = {}
    setAssets({})
    setDraft(initialDraft())
    setExportNote('')
  }

  const articles: ArticleOption[] = useMemo(
    () =>
      (['media', 'books'] as const).flatMap((id) =>
        siteCollections[id].items.map((item) => ({ path: `${siteCollections[id].route}/${item.slug}`, title: item.title })),
      ),
    [],
  )

  const tree = useMemo(() => {
    if (!collection) return ''
    const parts = directory.split('/')
    const lines = [zipFileName(draft.folder || '…')]
    parts.forEach((part, index) => lines.push(`${'   '.repeat(index)}└─ ${part}/`))
    const pad = '   '.repeat(parts.length)
    const files = ['index.md', ...usedAssets]
    files.forEach((name, index) => lines.push(`${pad}${index === files.length - 1 ? '└─' : '├─'} ${name}`))
    return lines.join('\n')
  }, [collection, directory, draft.folder, usedAssets])

  // ───────────── the page
  return (
    <section dir="rtl" className="mx-auto w-full max-w-5xl px-4 py-8 text-[var(--text)]">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-bold">ساخت مقالهٔ جدید (فایل md)</h1>
          <p className="m-0 mt-1 text-sm text-[var(--text-secondary)]">
            مسیر را انتخاب کنید، تنظیمات را بنویسید، متن را با دکمه‌ها بنویسید و یک فایل zip بگیرید که <code dir="ltr">content/…/index.md</code> داخلش است.
          </p>
        </div>
        <Link to="/" className={BUTTON}>
          بازگشت به سایت
        </Link>
      </header>

      <ol className="m-0 mb-6 flex list-none flex-wrap gap-2 p-0" aria-label="مرحله‌ها">
        {STEP_TITLES.map((title, index) => {
          const number = (index + 1) as Draft['step']
          const reachable = number <= draft.step || (number === 2 && canNext)
          return (
            <li key={title}>
              <button
                type="button"
                disabled={!reachable}
                aria-current={draft.step === number ? 'step' : undefined}
                onClick={() => update({ step: number })}
                className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-1.5 text-sm font-semibold text-[var(--text-secondary)] disabled:cursor-not-allowed disabled:opacity-50 aria-[current=step]:border-[var(--brand)] aria-[current=step]:bg-[var(--brand)] aria-[current=step]:text-[var(--brand-contrast)]"
              >
                <span className="grid size-5 place-items-center rounded-full bg-black/10 text-xs">{number.toLocaleString('fa-IR')}</span>
                {title}
              </button>
            </li>
          )
        })}
      </ol>

      {/* ───────── 1. the path */}
      {draft.step === 1 && (
        <div className="grid gap-6">
          <section aria-labelledby="path-title" className="grid gap-3">
            <h2 id="path-title" className="m-0 text-lg font-bold">
              ۱. مسیر
            </h2>
            <nav aria-label="مسیر انتخاب‌شده" dir="ltr" className="flex flex-wrap items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--surface-alt)] px-3 py-2 text-sm">
              <button type="button" className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-[var(--info)]" onClick={() => update({ collection: '', path: [] })}>
                content
              </button>
              {collection && (
                <>
                  <span>/</span>
                  <button type="button" className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-[var(--info)]" onClick={() => goTo(0)}>
                    {collection}
                  </button>
                </>
              )}
              {draft.path.map((segment, index) => (
                <span key={`${segment}-${index}`} className="flex items-center gap-1">
                  <span>/</span>
                  <button type="button" className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-[var(--info)]" onClick={() => goTo(index + 1)}>
                    {segment}
                  </button>
                </span>
              ))}
            </nav>

            {!collection ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {(['media', 'books'] as const).map((id) => (
                  <button key={id} type="button" onClick={() => update({ collection: id, path: [] })} className={`${BUTTON} justify-start py-4`}>
                    <Folder aria-hidden="true" className="size-5 text-[var(--brand)]" />
                    {COLLECTION_LABELS[id]}
                  </button>
                ))}
              </div>
            ) : (
              <>
                <ul className="m-0 grid list-none gap-1 p-0">
                  {foldersHere.length === 0 && <li className="text-sm text-[var(--text-secondary)]">این‌جا هنوز پوشه‌ای نیست؛ مقاله همین‌جا ساخته می‌شود، یا با «پوشهٔ جدید» یک پوشه بسازید.</li>}
                  {foldersHere.map((name) => {
                    const key = `${currentKey}/${name}`
                    const isNew = createdHere.includes(name)
                    const editing = renaming?.key === key
                    return (
                      <li key={name} className="flex items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-light)] bg-[var(--surface)] px-2 py-1">
                        <Folder aria-hidden="true" className="size-4 shrink-0 text-[var(--brand)]" />
                        {editing ? (
                          <form
                            className="flex flex-1 flex-wrap items-center gap-2"
                            onSubmit={(event) => {
                              event.preventDefault()
                              commitRename()
                            }}
                          >
                            <input
                              autoFocus
                              dir="ltr"
                              value={renaming.value}
                              aria-label="نام پوشه"
                              onChange={(event) => setRenaming({ key, value: event.target.value })}
                              className={`${FIELD} max-w-xs`}
                            />
                            <button type="submit" className={ICON_BUTTON} aria-label="ذخیرهٔ نام">
                              <Check aria-hidden="true" className="size-4" />
                            </button>
                            <button type="button" className={ICON_BUTTON} aria-label="لغو" onClick={() => { setRenaming(null); setRenameError('') }}>
                              <X aria-hidden="true" className="size-4" />
                            </button>
                            {renameError && <span role="alert" className="text-xs text-[var(--danger)]">{renameError}</span>}
                          </form>
                        ) : (
                          <>
                            <button
                              type="button"
                              dir="ltr"
                              onClick={() => update({ path: [...draft.path, name] })}
                              className="flex-1 cursor-pointer border-0 bg-transparent px-1 py-1.5 text-start text-sm font-medium text-[var(--text)]"
                            >
                              {name}
                              {isNew && <span className="ms-2 rounded bg-[var(--surface-alt)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--brand)]">جدید</span>}
                            </button>
                            {isNew ? (
                              <>
                                <button type="button" className={ICON_BUTTON} aria-label={`تغییر نام ${name}`} title="تغییر نام" onClick={() => { setRenaming({ key, value: name }); setRenameError('') }}>
                                  <Pencil aria-hidden="true" className="size-4" />
                                </button>
                                <button type="button" className={ICON_BUTTON} aria-label={`حذف ${name}`} title="حذف" onClick={() => removeFolder(name)}>
                                  <Trash2 aria-hidden="true" className="size-4" />
                                </button>
                              </>
                            ) : (
                              <span title="این پوشه از قبل در پروژه هست" className="px-2 text-[var(--text-secondary)]">
                                <Lock aria-hidden="true" className="size-4" />
                              </span>
                            )}
                          </>
                        )}
                      </li>
                    )
                  })}
                </ul>
                <div>
                  <button type="button" className={BUTTON} onClick={addFolder}>
                    <FolderPlus aria-hidden="true" className="size-4" />
                    پوشهٔ جدید (New folder)
                  </button>
                </div>
              </>
            )}
          </section>

          {collection && (
            <section aria-labelledby="folder-title" className="grid gap-2">
              <h2 id="folder-title" className="m-0 text-lg font-bold">
                نام پوشهٔ مقاله
              </h2>
              <p className="m-0 text-sm text-[var(--text-secondary)]">
                فایل <code dir="ltr">index.md</code> داخل این پوشه می‌رود، و آدرس مقاله و نام فایل zip هم همین است (فقط a-z، ۰-۹، - و _).
              </p>
              <input
                dir="ltr"
                value={draft.folder}
                placeholder="my-article"
                aria-label="نام پوشهٔ مقاله"
                onChange={(event) => update({ folder: event.target.value })}
                onBlur={() => update({ folder: normalizeSegment(draft.folder) })}
                className={`${FIELD} max-w-sm`}
              />
              {draft.folder && !folderValid && <p role="alert" className="m-0 text-sm text-[var(--danger)]">نام فقط می‌تواند حرف‌های انگلیسی کوچک، عدد، - و _ باشد.</p>}
              {overwrites && <p role="alert" className="m-0 text-sm text-[var(--danger)]">مقاله‌ای با همین آدرس از قبل هست؛ با باز کردن این zip روی پروژه، جایگزین آن می‌شود.</p>}
              {folderValid && (
                <p dir="ltr" className="m-0 text-sm text-[var(--text-secondary)]">
                  {articleDirectory({ collection, path: draft.path, folder: draft.folder })}/index.md
                </p>
              )}
            </section>
          )}
        </div>
      )}

      {/* ───────── 2. settings */}
      {draft.step === 2 && (
        <section aria-labelledby="settings-title" className="grid gap-5">
          <h2 id="settings-title" className="m-0 text-lg font-bold">
            ۲. تنظیمات
          </h2>
          <div className="grid gap-1">
            <label htmlFor="setting-title" className="text-sm font-semibold">
              اسم مقاله (عنوان) <span className="text-[var(--danger)]">*</span>
            </label>
            <input id="setting-title" value={draft.settings.title} onChange={(event) => updateSettings({ title: event.target.value })} className={FIELD} />
            {!titleValid && <span className="text-xs text-[var(--text-secondary)]">فقط این یکی واجب است؛ بقیه اختیاری‌اند. عنوان اولین خط <code dir="ltr">#</code> مقاله می‌شود.</span>}
          </div>

          <p className="m-0 text-sm text-[var(--text-secondary)]">
            اختیاری‌ها در بالای فایل، بین دو خط <code dir="ltr">---</code> نوشته می‌شوند:
          </p>

          <div className="grid gap-1">
            <label htmlFor="setting-tags" className="text-sm font-semibold">برچسب‌ها (tags)</label>
            <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--surface)] p-2">
              {draft.settings.tags.map((tag) => (
                <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-alt)] px-3 py-1 text-sm">
                  {tag}
                  <button type="button" aria-label={`حذف ${tag}`} className="cursor-pointer border-0 bg-transparent p-0" onClick={() => updateSettings({ tags: draft.settings.tags.filter((item) => item !== tag) })}>
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                </span>
              ))}
              <input
                id="setting-tags"
                value={tagText}
                placeholder="برچسب را بنویسید و Enter بزنید"
                onChange={(event) => setTagText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ',' || event.key === '،') {
                    event.preventDefault()
                    const tag = tagText.trim()
                    if (tag && !draft.settings.tags.includes(tag)) updateSettings({ tags: [...draft.settings.tags, tag] })
                    setTagText('')
                  }
                }}
                className="min-w-48 flex-1 border-0 bg-transparent px-1 py-1 text-sm text-[var(--text)] outline-none"
              />
            </div>
          </div>

          <div className="grid gap-1">
            <label htmlFor="setting-suggestions" className="text-sm font-semibold">پیشنهادهای جست‌وجو (suggestions)</label>
            <textarea
              id="setting-suggestions"
              rows={4}
              value={draft.settings.suggestions.join('\n')}
              placeholder="هر خط یک عبارت؛ اگر کاربر دقیقاً همین را جست‌وجو کند، مستقیم به مقاله می‌رود"
              onChange={(event) => updateSettings({ suggestions: event.target.value.split('\n').map((line) => line.trim()).filter(Boolean) })}
              className={FIELD}
            />
          </div>

          <div className="grid gap-1">
            <label htmlFor="setting-description" className="text-sm font-semibold">توضیح کوتاه (description)</label>
            <textarea id="setting-description" rows={2} value={draft.settings.description} onChange={(event) => updateSettings({ description: event.target.value })} className={FIELD} />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="grid gap-1">
              <label htmlFor="setting-reading" className="text-sm font-semibold">زمان مطالعه (دقیقه)</label>
              <input id="setting-reading" type="number" min={1} value={draft.settings.readingTime} onChange={(event) => updateSettings({ readingTime: event.target.value })} className={FIELD} />
            </div>
            <div className="grid gap-1">
              <label htmlFor="setting-lang" className="text-sm font-semibold">زبان (lang)</label>
              <input id="setting-lang" dir="ltr" value={draft.settings.lang} placeholder="fa" onChange={(event) => updateSettings({ lang: event.target.value })} className={FIELD} />
            </div>
            <div className="grid gap-1">
              <label htmlFor="setting-dir" className="text-sm font-semibold">جهت (dir)</label>
              <select id="setting-dir" value={draft.settings.dir} onChange={(event) => updateSettings({ dir: event.target.value as ArticleSettings['dir'] })} className={FIELD}>
                <option value="">پیش‌فرض</option>
                <option value="rtl">راست‌به‌چپ</option>
                <option value="ltr">چپ‌به‌راست</option>
              </select>
            </div>
          </div>

          <div className="grid gap-1">
            <span className="text-sm font-semibold">کاور (عکس کارت)</span>
            <div className="flex flex-wrap items-center gap-2">
              <input
                aria-label="آدرس عکس کاور"
                dir="ltr"
                value={draft.settings.cover}
                placeholder="https://… (آدرس عکس کاور)"
                onChange={(event) => updateSettings({ cover: event.target.value })}
                className={`${FIELD} max-w-md`}
              />
              <label className={BUTTON}>
                یا فایل از رایانه
                <input type="file" hidden accept="image/*" onChange={(event) => { chooseCover(event.target.files?.[0]); event.target.value = '' }} />
              </label>
              {coverName && (
                <span className="inline-flex items-center gap-1 text-sm" dir="ltr">
                  {coverName}
                  <button type="button" aria-label="حذف فایل کاور" className={ICON_BUTTON} onClick={() => chooseCover(undefined)}>
                    <X aria-hidden="true" className="size-4" />
                  </button>
                </span>
              )}
            </div>
            <span className="text-xs text-[var(--text-secondary)]">فایل، با نام cover کنار index.md در zip می‌رود و خودکار شناخته می‌شود.</span>
          </div>

          <div className="grid gap-1">
            <label htmlFor="setting-embed" className="text-sm font-semibold">کاور ویدیویی / جاسازی‌شده (coverEmbed)</label>
            <input id="setting-embed" dir="ltr" value={draft.settings.coverEmbed} placeholder="https://youtu.be/…" onChange={(event) => updateSettings({ coverEmbed: event.target.value })} className={FIELD} />
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={draft.settings.hidden} onChange={(event) => updateSettings({ hidden: event.target.checked })} />
            مقاله در سایت منتشرشده نمایش داده نشود (<code dir="ltr">show: false</code>)
          </label>
        </section>
      )}

      {/* ───────── 3. writing */}
      {draft.step === 3 && (
        <section aria-labelledby="write-title" className="grid gap-3">
          <h2 id="write-title" className="m-0 text-lg font-bold">
            ۳. نوشتن
          </h2>
          <p className="m-0 text-sm text-[var(--text-secondary)]">
            متن ساده بنویسید و برای هر المنت از دکمه‌های بالا استفاده کنید. عکس، ویدیو و صدا هم آدرس می‌گیرند هم فایل از رایانه (فایل کنار index.md در zip می‌رود).
          </p>
          <MarkdownEditor value={draft.body} onChange={(body) => update({ body })} previewValue={previewBody} articles={articles} registerFile={registerFile} />
        </section>
      )}

      {/* ───────── 4. export */}
      {draft.step === 4 && collection && (
        <section aria-labelledby="export-title" className="grid gap-4">
          <h2 id="export-title" className="m-0 text-lg font-bold">
            ۴. خروجی
          </h2>
          {!titleValid && <p role="alert" className="m-0 text-sm text-[var(--danger)]">عنوان مقاله خالی است؛ در مرحلهٔ «تنظیمات» آن را بنویسید.</p>}
          {missingFiles.length > 0 && (
            <p role="alert" className="m-0 text-sm text-[var(--danger)]">
              این فایل‌ها در متن هستند ولی انتخاب نشده‌اند (بعد از بارگذاری دوبارهٔ صفحه فایل‌ها از دست می‌روند): <span dir="ltr">{missingFiles.join(', ')}</span>
            </p>
          )}
          <p className="m-0 text-sm text-[var(--text-secondary)]">
            فایل zip را در ریشهٔ پروژه باز کنید (پوشهٔ <code dir="ltr">content</code> کنار پوشهٔ <code dir="ltr">src</code> است) و بعد مقاله را با دستورهای README منتشر کنید.
          </p>
          <pre dir="ltr" className="m-0 overflow-auto rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface-alt)] p-4 text-sm leading-7">{tree}</pre>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={PRIMARY} onClick={() => void download()} disabled={!titleValid}>
              <Download aria-hidden="true" className="size-4" />
              دانلود {zipFileName(draft.folder)}
            </button>
            <button type="button" className={BUTTON} onClick={() => void copyMarkdown()}>
              <Copy aria-hidden="true" className="size-4" />
              کپی متن index.md
            </button>
            <button type="button" className={BUTTON} onClick={startOver}>
              شروع یک مقالهٔ دیگر
            </button>
            {exportNote && <span role="status" className="text-sm text-[var(--text-secondary)]">{exportNote}</span>}
          </div>
          <details>
            <summary className="cursor-pointer text-sm font-semibold">دیدن متن index.md</summary>
            <pre dir="auto" className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface)] p-4 text-sm leading-7">{markdown}</pre>
          </details>
        </section>
      )}

      <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-light)] pt-4">
        <button type="button" className={BUTTON} disabled={draft.step === 1} onClick={() => update({ step: (draft.step - 1) as Draft['step'] })}>
          <ArrowRight aria-hidden="true" className="size-4" />
          مرحلهٔ قبل
        </button>
        {draft.step < 4 && (
          <button type="button" className={PRIMARY} disabled={!canNext} onClick={() => update({ step: (draft.step + 1) as Draft['step'] })}>
            مرحلهٔ بعد
            <ArrowLeft aria-hidden="true" className="size-4" />
          </button>
        )}
      </footer>
    </section>
  )
}
