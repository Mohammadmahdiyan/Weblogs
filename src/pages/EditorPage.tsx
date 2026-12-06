import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, Check, Copy, Download, FileText, Folder, FolderPlus, Lock, PenLine, Pencil, Settings2, Trash2, Upload, X } from 'lucide-react'
import { ToastContainer, toast } from 'react-toastify'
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
  parseMarkdownDocument,
  sanitizeSegmentWhileTyping,
  safeFileName,
  zipFileName,
  type ArticleSettings,
} from '../lib/editorDoc'
import { createZip } from '../lib/zip'
import { MarkdownEditor } from '../components/editor/MarkdownEditor'
import type { ArticleOption } from '../components/editor/ElementDialog'
import { Badge, Button, Card, Field, IconButton, Kbd, Modal } from '../components/editor/ui'
import { normalizeDoubleClickSelection } from '../components/editor/textSelection'
import { checkboxClassName, controlClassName } from '../components/editor/ui.styles'

/** Everything typed so far; kept in the browser, so a reload does not lose the text (chosen files are not kept). */
interface Draft {
  step: 1 | 2 | 3 | 4
  optionalSettingsExpanded: boolean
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

const STEP_TITLES = ['انتخاب', 'تنظیمات', 'نوشتن', 'خروجی'] as const
const STEP_HELPERS = [
  'نوع نوشته و دسته‌بندی آن را انتخاب کنید.',
  'عنوان را وارد کنید؛ اطلاعات تکمیلی را فقط در صورت نیاز باز کنید.',
  'متن را بنویسید و نتیجه را در پیش‌نمایش ببینید.',
  'ساختار خروجی را بررسی و فایل‌های مقاله را دریافت کنید.',
] as const
const STEP_ICONS = [Folder, Settings2, PenLine, Download] as const

const initialDraft = (): Draft => ({ step: 1, optionalSettingsExpanded: false, collection: '', path: [], created: [], folder: '', settings: emptySettings(), body: '' })

function loadDraft(): Draft {
  try {
    const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as Partial<Draft> | null
    if (!saved || typeof saved !== 'object') return initialDraft()
    const savedLang = saved.settings?.lang
    const lang = savedLang === 'fa' || savedLang === 'en' || savedLang === 'ar' ? savedLang : ''
    return {
      ...initialDraft(),
      ...saved,
      optionalSettingsExpanded: saved.optionalSettingsExpanded === true,
      settings: { ...emptySettings(), ...saved.settings, lang },
    }
  } catch {
    return initialDraft()
  }
}

const COLLECTION_LABELS: Record<CollectionId, string> = { media: 'مقاله', books: 'کتاب' }

/** Replaces the folder `from` (`media/a/b`) by `to` in a list of such keys, for the folders inside it as well. */
const renamePrefix = (keys: readonly string[], from: string, to: string): string[] =>
  keys.map((key) => (key === from ? to : key.startsWith(`${from}/`) ? `${to}${key.slice(from.length)}` : key))

function EditorStepHeading({ step }: { step: Draft['step'] }) {
  const StepIcon = STEP_ICONS[step - 1]
  return (
    <div data-step-heading tabIndex={-1} className="mb-6 flex scroll-mt-24 items-start gap-3 rounded-[var(--radius-md)] bg-[var(--surface-alt)] p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--info)]">
      <span className="grid size-11 shrink-0 place-items-center rounded-[var(--radius-md)] bg-[var(--surface)] text-[var(--brand)] shadow-[var(--shadow-card)]">
        <StepIcon aria-hidden="true" className="size-5" />
      </span>
      <div className="min-w-0">
        <h2 className="m-0 text-lg font-bold leading-7">{step.toLocaleString('fa-IR')}. {STEP_TITLES[step - 1]}</h2>
        <p className="m-0 mt-1 text-sm leading-6 text-[var(--text-secondary)]">{STEP_HELPERS[step - 1]}</p>
      </div>
    </div>
  )
}

export function EditorPage() {
  const [draft, setDraft] = useState<Draft>(loadDraft)
  const [renaming, setRenaming] = useState<{ key: string; value: string; removeOnCancel?: boolean } | null>(null)
  const [renameError, setRenameError] = useState('')
  const [selectedFolder, setSelectedFolder] = useState('')
  const [tagText, setTagText] = useState('')
  const [assets, setAssets] = useState<Record<string, { file: File; url: string }>>({})
  const assetsRef = useRef(assets)
  const [editPicker, setEditPicker] = useState(false)
  const [editNote, setEditNote] = useState('')
  const [confirmStartOver, setConfirmStartOver] = useState(false)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [toastTheme, setToastTheme] = useState<'light' | 'dark'>('light')
  const mdFileRef = useRef<HTMLInputElement>(null)
  const renameInputRef = useRef<HTMLInputElement>(null)
  const stepCardRef = useRef<HTMLDivElement>(null)
  const optionalSettingsRef = useRef<HTMLDivElement>(null)
  const folderSectionRef = useRef<HTMLElement>(null)
  const articleFolderInputRef = useRef<HTMLInputElement>(null)
  const choiceWasEmptyRef = useRef(!draft.collection)
  const initialStepRef = useRef(draft.step)

  useEffect(() => {
    document.title = 'ساخت مقالهٔ جدید (md)'
    if (new URLSearchParams(window.location.search).get('edit') === '1') setEditPicker(true)
    const originalState = window.history.state && typeof window.history.state === 'object' ? window.history.state : {}
    window.history.replaceState({ ...originalState, editorStep: Math.max(1, initialStepRef.current - 1) }, '', window.location.href)
    window.history.pushState({ ...originalState, editorStep: initialStepRef.current }, '', window.location.href)
    const onPopState = (event: PopStateEvent) => {
      const step = event.state?.editorStep
      if (Number.isInteger(step) && step >= 1 && step <= 4) {
        setDraft((current) => ({ ...current, step }))
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    if (renaming?.key) {
      renameInputRef.current?.focus()
      renameInputRef.current?.select()
    }
  }, [renaming?.key])

  useEffect(() => {
    if (!draft.collection || !choiceWasEmptyRef.current) {
      choiceWasEmptyRef.current = !draft.collection
      return
    }
    choiceWasEmptyRef.current = false
    const frame = window.requestAnimationFrame(() => {
      folderSectionRef.current?.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'start',
      })
      folderSectionRef.current?.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [draft.collection])

  useEffect(() => {
    if (draft.step === initialStepRef.current) return
    const frame = window.requestAnimationFrame(() => {
      const heading = stepCardRef.current?.querySelector<HTMLElement>('[data-step-heading]')
      heading?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
      const firstControl = stepCardRef.current?.querySelector<HTMLElement>('input:not([type="hidden"]):not([type="file"]), textarea, select, button:not([disabled])')
      firstControl?.focus({ preventScroll: true })
      initialStepRef.current = draft.step
    })
    return () => window.cancelAnimationFrame(frame)
  }, [draft.step])

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
      setSavedAt(Date.now())
    } catch {
      toast.error('پیش‌نویس در این مرورگر ذخیره نشد.', { toastId: 'editor-storage-error' })
    }
  }, [draft])

  useEffect(() => {
    const observer = new MutationObserver(() => setToastTheme(document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    setToastTheme(document.documentElement.classList.contains('dark') ? 'dark' : 'light')
    return () => observer.disconnect()
  }, [])

  useEffect(
    () => () => {
      for (const asset of Object.values(assetsRef.current)) URL.revokeObjectURL(asset.url)
    },
    [],
  )

  const update = (changes: Partial<Draft>) => setDraft((previous) => ({ ...previous, ...changes }))
  const updateSettings = (changes: Partial<ArticleSettings>) => setDraft((previous) => ({ ...previous, settings: { ...previous.settings, ...changes } }))
  const navigateStep = (step: Draft['step']) => {
    if (step === draft.step) return
    const currentState = window.history.state && typeof window.history.state === 'object' ? window.history.state : {}
    window.history.pushState({ ...currentState, editorStep: step }, '', window.location.href)
    update({ step })
  }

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
  function importMarkdown(markdown: string, fileName?: string, destination?: { collection: CollectionId; path: string[]; folder: string }) {
    const parsed = parseMarkdownDocument(markdown)
    const name = fileName?.replace(/\.md$/i, '')
    setDraft((previous) => ({
      ...previous,
      ...(destination
        ? { collection: destination.collection, path: destination.path, folder: destination.folder }
        : { folder: name && isValidSegment(normalizeSegment(name)) ? normalizeSegment(name) : previous.folder }),
      settings: parsed.settings,
      body: parsed.body,
    }))
    navigateStep(2)
    setEditPicker(false)
    setEditNote('')
  }
  async function importMarkdownFile(file: File) {
    try {
      await importMarkdown(await file.text(), file.name)
    } catch {
      setEditNote('خواندن فایل md ممکن نشد.')
    }
  }
  async function openExistingArticle(article: ArticleOption) {
    setEditNote('')
    try {
      const [route, ...parts] = article.path.replace(/^\//, '').split('/')
      if ((route !== 'media' && route !== 'books') || parts.length === 0) throw new Error('Invalid article route')
      const loader = siteCollections[route].bodies[parts.join('/')]
      if (!loader) throw new Error(`No source available for ${article.path}`)
      const body = await loader()
      importMarkdown(body.default, undefined, {
        collection: route,
        path: parts.slice(0, -1),
        folder: parts[parts.length - 1],
      })
    } catch {
      setEditNote('این مقاله در فایل‌بندی فعلی قابل خواندن نبود؛ فایل md را از رایانه انتخاب کنید.')
    }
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
    if (!collection) return
    let name = 'new-folder'
    for (let counter = 2; foldersHere.includes(name); counter += 1) name = `new-folder-${counter}`
    const key = `${currentKey}/${name}`
    update({ created: [...draft.created, key] })
    setSelectedFolder(name)
    setRenaming({ key, value: name, removeOnCancel: true })
    setRenameError('')
  }

  function cancelRename() {
    if (!renaming) return
    const isNewFolder = renaming.removeOnCancel === true
    if (isNewFolder) {
      update({ created: draft.created.filter((key) => key !== renaming.key && !key.startsWith(`${renaming.key}/`)) })
      setSelectedFolder('')
    }
    setRenaming(null)
    setRenameError('')
    if (isNewFolder) {
      window.requestAnimationFrame(() => folderSectionRef.current?.querySelector<HTMLButtonElement>('[data-new-folder-button]')?.focus())
    }
  }

  function changeFolderName(value: string, caret: number) {
    if (!renaming) return
    const sanitized = sanitizeSegmentWhileTyping(value, caret)
    setRenaming({ ...renaming, value: sanitized.value })
    window.requestAnimationFrame(() => renameInputRef.current?.setSelectionRange(sanitized.caret, sanitized.caret))
  }

  function changeArticleFolder(value: string, caret: number) {
    const sanitized = sanitizeSegmentWhileTyping(value, caret)
    update({ folder: sanitized.value })
    window.requestAnimationFrame(() => articleFolderInputRef.current?.setSelectionRange(sanitized.caret, sanitized.caret))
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
    setSelectedFolder(newName)
    setRenaming(null)
    setRenameError('')
    focusFolder(newName)
  }

  function removeFolder(name: string) {
    const key = `${currentKey}/${name}`
    update({ created: draft.created.filter((item) => item !== key && !item.startsWith(`${key}/`)) })
    if (selectedFolder === name) setSelectedFolder('')
  }

  function goTo(depth: number) {
    update({ path: draft.path.slice(0, depth) })
    setSelectedFolder('')
  }

  function chooseCollection(id: CollectionId) {
    update({ collection: id, path: [] })
    setSelectedFolder('')
    setRenaming(null)
    setRenameError('')
  }

  function focusFolder(name: string) {
    setSelectedFolder(name)
    window.requestAnimationFrame(() => {
      const buttons = Array.from(stepCardRef.current?.querySelectorAll<HTMLButtonElement>('[data-folder-name]') ?? [])
      buttons.find((button) => button.dataset.folderName === name)?.focus()
    })
  }

  const folderValid = isValidSegment(draft.folder)
  const overwrites = collection && folderValid ? articleExists(slugs, draft.path, draft.folder) : false
  const titleValid = draft.settings.title.trim().length > 0
  const canNext = draft.step === 1 ? Boolean(collection) && folderValid : draft.step === 2 ? titleValid : true
  const nextReason = draft.step === 1
    ? !collection
      ? 'برای ادامه، نوع محتوا را انتخاب کنید.'
      : !folderValid
        ? 'برای ادامه، نام پوشهٔ مقاله را بنویسید.'
        : ''
    : draft.step === 2 && !titleValid
      ? 'برای ادامه، عنوان را بنویسید.'
      : ''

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
  const hasUnsavedContent = Boolean(draft.settings.title.trim() || draft.body.trim() || Object.keys(assets).length > 0)

  function handleEditorKeydown(event: KeyboardEvent) {
    if (draft.step !== 1 || (event.target instanceof HTMLElement && event.target.closest('[role="dialog"]'))) return
    const target = event.target instanceof HTMLElement ? event.target : null
    if (target?.closest('input, textarea, select, [contenteditable="true"]')) return

    if ((event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'n') || (event.altKey && event.key.toLowerCase() === 'n')) {
      event.preventDefault()
      addFolder()
      return
    }
    if (event.key === 'F2') {
      event.preventDefault()
      const name = selectedFolder || foldersHere[0]
      if (name && createdHere.includes(name)) {
        setSelectedFolder(name)
        setRenaming({ key: `${currentKey}/${name}`, value: name })
        setRenameError('')
      }
      return
    }
    if (event.key === 'Escape' && renaming) {
      event.preventDefault()
      cancelRename()
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (foldersHere.length === 0) return
      event.preventDefault()
      const currentIndex = foldersHere.indexOf(selectedFolder)
      const direction = event.key === 'ArrowDown' ? 1 : -1
      const nextIndex = currentIndex < 0
        ? direction > 0 ? 0 : foldersHere.length - 1
        : (currentIndex + direction + foldersHere.length) % foldersHere.length
      focusFolder(foldersHere[nextIndex])
      return
    }
    if (event.key === 'Enter' && selectedFolder && foldersHere.includes(selectedFolder)) {
      event.preventDefault()
      update({ path: [...draft.path, selectedFolder] })
      setSelectedFolder('')
      return
    }
    if (event.key === 'Backspace' && draft.path.length > 0) {
      event.preventDefault()
      goTo(draft.path.length - 1)
    }
  }

  useEffect(() => {
    window.addEventListener('keydown', handleEditorKeydown)
    return () => window.removeEventListener('keydown', handleEditorKeydown)
  })

  useEffect(() => {
    if (!hasUnsavedContent) return
    const warnBeforeLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeLeave)
    return () => window.removeEventListener('beforeunload', warnBeforeLeave)
  }, [hasUnsavedContent])

  useEffect(() => {
    if (optionalSettingsRef.current) optionalSettingsRef.current.inert = !draft.optionalSettingsExpanded
  }, [draft.optionalSettingsExpanded, draft.step])

  async function download() {
    if (!collection) return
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
      toast.success(`فایل ${zipFileName(draft.folder)} آمادهٔ دریافت است.`)
    } catch (error) {
      console.error('Making the zip failed:', error)
      toast.error('ساخت فایل zip انجام نشد.')
    }
  }

  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(markdown)
      toast.success('متن فایل مقاله کپی شد.')
    } catch {
      toast.error('کپی متن ممکن نشد؛ دسترسی کلیپ‌بورد را بررسی کنید.')
    }
  }

  function startOver() {
    for (const name of Object.keys(assetsRef.current)) URL.revokeObjectURL(assetsRef.current[name].url)
    assetsRef.current = {}
    setAssets({})
    setDraft(initialDraft())
    try {
      localStorage.removeItem(DRAFT_KEY)
    } catch (error) {
      console.error('Removing the editor draft failed:', error)
      toast.error('پیش‌نویس قبلی از حافظهٔ مرورگر پاک نشد.')
    }
    setSavedAt(null)
    setConfirmStartOver(false)
    toast.info('پیش‌نویس تازه‌ای آغاز شد.')
  }

  const articles: ArticleOption[] = useMemo(
    () =>
      (['media', 'books'] as const).flatMap((id) =>
        siteCollections[id].items.map((item) => ({ path: `${siteCollections[id].route}/${item.slug}`, title: item.title })),
      ),
    [],
  )
  const existingTags = useMemo(
    () => [...new Set((['media', 'books'] as const).flatMap((id) => siteCollections[id].items.flatMap((item) => item.tags)))].sort((a, b) => a.localeCompare(b)),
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
    <>
      <main
        dir="rtl"
        onDoubleClickCapture={(event) => normalizeDoubleClickSelection(event.target)}
        className={`mx-auto w-full px-4 pb-8 pt-5 text-[var(--text)] sm:px-6 sm:pt-8 ${draft.step === 3 ? 'max-w-6xl' : 'max-w-4xl'}`}
      >
        <Card className="mb-5">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div className="min-w-0">
              <h1 className="m-0 text-xl font-extrabold leading-8 sm:text-2xl">ساخت و ویرایش مقاله</h1>
              <p className="m-0 mt-1 truncate text-sm leading-6 text-[var(--text-secondary)]">
                نوع محتوای دلخواه را انتخاب کنید، بنویسید و خروجی آن را دریافت کنید.
              </p>
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {savedAt ? (
                <Badge tone="success">
                  پیش‌نویس ذخیره شد · {new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit' }).format(savedAt)}
                </Badge>
              ) : (
                <Badge>در انتظار ذخیره</Badge>
              )}
              <Button type="button" variant="secondary" size="sm" icon={<Pencil aria-hidden="true" className="size-4" />} onClick={() => setEditPicker(true)}>
                ویرایش مقاله
              </Button>
              <Button type="button" variant="ghost" size="sm" icon={<Trash2 aria-hidden="true" className="size-4" />} onClick={() => setConfirmStartOver(true)}>
                شروع از نو
              </Button>
              <Button to="/" size="sm">بازگشت به سایت</Button>
            </div>
          </div>
        </Card>

        <nav aria-label="مراحل ساخت مقاله" className="mb-5">
          <div className="hidden items-center sm:flex">
            {STEP_TITLES.map((title, index) => {
              const step = (index + 1) as Draft['step']
              const reachable = step <= draft.step || (step === draft.step + 1 && canNext)
              const done = step < draft.step
              const current = step === draft.step
              return (
                <div key={title} className="flex min-w-0 flex-1 items-center last:flex-none">
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={!reachable || current}
                    aria-current={current ? 'step' : undefined}
                    onClick={() => navigateStep(step)}
                    className="flex min-w-0 flex-col gap-1 px-2 py-1"
                  >
                    <span className={`grid size-10 place-items-center rounded-full border-2 text-sm font-bold ${done ? 'border-[var(--brand)] bg-[var(--brand)] text-[var(--brand-contrast)]' : current ? 'border-[var(--brand)] bg-[var(--surface)] text-[var(--brand)]' : 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text-secondary)]'}`}>
                      {done ? <Check aria-hidden="true" className="size-5" /> : (step).toLocaleString('fa-IR')}
                    </span>
                    <span className={`whitespace-nowrap text-xs ${current ? 'font-bold text-[var(--text)]' : 'text-[var(--text-secondary)]'}`}>{title}</span>
                  </Button>
                  {index < STEP_TITLES.length - 1 && (
                    <span aria-hidden="true" className={`mx-2 h-0.5 min-w-5 flex-1 rounded-full ${done ? 'bg-[var(--brand)]' : 'bg-[var(--border-strong)]'}`} />
                  )}
                </div>
              )
            })}
          </div>
          <Card className="sm:hidden">
            <div className="flex items-center justify-between gap-3 text-sm font-semibold">
              <span>مرحلهٔ {draft.step.toLocaleString('fa-IR')} از ۴ — {STEP_TITLES[draft.step - 1]}</span>
              <span className="text-xs text-[var(--text-secondary)]">{Math.round((draft.step / 4) * 100).toLocaleString('fa-IR')}٪</span>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--surface-alt)]" role="progressbar" aria-label="پیشرفت مراحل" aria-valuemin={1} aria-valuemax={4} aria-valuenow={draft.step}>
              <span className="block h-full rounded-full bg-[var(--brand)] transition-[width] duration-150 motion-reduce:transition-none" style={{ width: `${draft.step * 25}%` }} />
            </div>
          </Card>
        </nav>

        <Modal title="ویرایش مقالهٔ موجود" open={editPicker} onClose={() => setEditPicker(false)} className="max-w-2xl">
          <div className="grid gap-4">
            <div>
              <Button type="button" icon={<Upload aria-hidden="true" className="size-4" />} onClick={() => mdFileRef.current?.click()}>
                انتخاب فایل md از رایانه
              </Button>
              <input
                ref={mdFileRef}
                type="file"
                hidden
                accept=".md,text/markdown,text/plain"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (file) void importMarkdownFile(file)
                }}
              />
            </div>
            <p className="m-0 text-sm text-[var(--text-secondary)]">یا یک مقالهٔ فعلی را انتخاب کنید:</p>
            <div className="grid max-h-64 gap-2 overflow-y-auto">
              {articles.map((article) => (
                <Button key={article.path} type="button" variant="secondary" onClick={() => void openExistingArticle(article)} className="min-w-0 justify-between text-start">
                  <span className="min-w-0 truncate">{article.title}</span>
                  <span dir="ltr" className="max-w-[45%] break-all text-xs text-[var(--text-secondary)]">{article.path}</span>
                </Button>
              ))}
              {articles.length === 0 && (
                <div className="grid justify-items-center gap-2 rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] p-6 text-center">
                  <FileText aria-hidden="true" className="size-8 text-[var(--text-secondary)]" />
                  <p className="m-0 text-sm text-[var(--text-secondary)]">مقاله‌ای برای انتخاب پیدا نشد؛ فایل md را از رایانه بارگذاری کنید.</p>
                </div>
              )}
            </div>
            {editNote && <p role="alert" className="m-0 text-sm text-[var(--danger)]">{editNote}</p>}
          </div>
        </Modal>

      {/* ───────── 1. the path */}
      {draft.step === 1 && (
        <div key={draft.step} ref={stepCardRef} className="editor-step-enter">
          <Card className="grid gap-6">
            <EditorStepHeading step={1} />
            <section aria-labelledby="content-choice-heading" className="grid gap-3">
              <h2 id="content-choice-heading" className="m-0 text-lg font-bold">چه چیزی اضافه می‌کنید؟</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {(['media', 'books'] as const).map((id) => (
                  <Button
                    key={id}
                    type="button"
                    variant={collection === id ? 'primary' : 'secondary'}
                    aria-pressed={collection === id}
                    onClick={() => chooseCollection(id)}
                    className="h-auto min-h-28 justify-start whitespace-normal p-4 text-start"
                  >
                    {id === 'media'
                      ? <FileText aria-hidden="true" className="size-6 shrink-0" />
                      : <BookOpen aria-hidden="true" className="size-6 shrink-0" />}
                    <span className="grid gap-1">
                      <span className="text-base font-bold">{COLLECTION_LABELS[id]}</span>
                      <span className="text-xs font-normal leading-5">
                        {id === 'media'
                          ? 'یک نوشته با عنوان و متن؛ بدون صفحه‌بندی'
                          : 'چند صفحه؛ هر صفحه یک فایل جدا'}
                      </span>
                    </span>
                  </Button>
                ))}
              </div>
            </section>

            {collection && (
              <>
                <section ref={folderSectionRef} tabIndex={-1} aria-labelledby="parent-folder-heading" className="grid scroll-mt-24 gap-4 rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface-alt)] p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--info)]">
                  <div className="grid gap-1">
                    <h2 id="parent-folder-heading" className="m-0 text-lg font-bold">کجا قرار بگیرد؟</h2>
                    <p className="m-0 text-sm font-semibold">دسته (پوشهٔ والد)</p>
                    <p className="m-0 text-xs leading-5 text-[var(--text-secondary)]">دسته برای مرتب‌کردن محتواست؛ پوشهٔ مخصوص مقاله یا کتاب را در بخش بعدی نام‌گذاری کنید.</p>
                  </div>

                  <nav aria-label="دستهٔ فعلی" dir="ltr" className="flex flex-wrap items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--surface)] px-3 py-2 text-sm">
                    <Button type="button" variant="ghost" size="sm" className="min-h-10 px-2 text-[var(--info)]" onClick={() => goTo(0)}>content</Button>
                    <span aria-hidden="true">/</span>
                    <Button type="button" variant="ghost" size="sm" className="min-h-10 px-2 text-[var(--info)]" onClick={() => goTo(0)}>{collection}</Button>
                    {draft.path.map((segment, index) => (
                      <span key={`${segment}-${index}`} className="flex items-center gap-1">
                        <span aria-hidden="true">/</span>
                        <Button type="button" variant="ghost" size="sm" className="min-h-10 px-2 text-[var(--info)]" onClick={() => goTo(index + 1)}>{segment}</Button>
                      </span>
                    ))}
                  </nav>

                  <ul aria-label="دسته‌های داخل این پوشه" className="m-0 grid list-none gap-2 p-0">
                    {foldersHere.length === 0 && (
                      <li className="rounded-[var(--radius-sm)] border border-dashed border-[var(--border-strong)] p-3 text-sm text-[var(--text-secondary)]">
                        این دسته هنوز زیرپوشه‌ای ندارد؛ می‌توانید همین‌جا بمانید یا یک دستهٔ جدید بسازید.
                      </li>
                    )}
                    {foldersHere.map((name) => {
                      const key = `${currentKey}/${name}`
                      const isNew = createdHere.includes(name)
                      const editing = renaming?.key === key
                      const selected = selectedFolder === name
                      return (
                        <li key={name} className={`flex min-w-0 flex-wrap items-center gap-2 rounded-[var(--radius-sm)] border bg-[var(--surface)] p-2 ${selected ? 'border-[var(--brand)] ring-1 ring-[var(--brand)]' : 'border-[var(--border-light)]'}`}>
                          <Folder aria-hidden="true" className="size-4 shrink-0 text-[var(--brand)]" />
                          {editing && renaming ? (
                            <form
                              className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
                              onSubmit={(event) => {
                                event.preventDefault()
                                commitRename()
                              }}
                            >
                              <input
                                ref={renameInputRef}
                                autoFocus
                                dir="ltr"
                                value={renaming.value}
                                aria-label="نام دسته"
                                onChange={(event) => changeFolderName(event.target.value, event.target.selectionStart ?? event.target.value.length)}
                                onBlur={() => setRenaming((current) => current ? { ...current, value: normalizeSegment(current.value) } : current)}
                                onKeyDown={(event) => {
                                  if (event.key === 'Enter') {
                                    event.preventDefault()
                                    event.stopPropagation()
                                    commitRename()
                                  }
                                  if (event.key === 'Escape') {
                                    event.preventDefault()
                                    event.stopPropagation()
                                    cancelRename()
                                  }
                                }}
                                className={`${controlClassName} min-w-0 flex-1`}
                              />
                              <IconButton type="submit" label="ذخیرهٔ نام دسته"><Check aria-hidden="true" className="size-4" /></IconButton>
                              <IconButton label="لغو تغییر نام" onClick={cancelRename}><X aria-hidden="true" className="size-4" /></IconButton>
                              {renameError && <span role="alert" className="w-full text-xs text-[var(--danger)]">{renameError}</span>}
                            </form>
                          ) : (
                            <>
                              <Button
                                type="button"
                                variant="ghost"
                                dir="ltr"
                                data-folder-name={name}
                                aria-current={selected ? 'true' : undefined}
                                onFocus={() => setSelectedFolder(name)}
                                onClick={() => {
                                  update({ path: [...draft.path, name] })
                                  setSelectedFolder('')
                                }}
                                className="min-w-0 flex-1 justify-start text-start"
                              >
                                {name}
                                {isNew && <Badge tone="success" className="ms-2">جدید</Badge>}
                              </Button>
                              {isNew ? (
                                <>
                                  <IconButton label={`تغییر نام ${name}`} onClick={() => { setSelectedFolder(name); setRenaming({ key, value: name }); setRenameError('') }}><Pencil aria-hidden="true" className="size-4" /></IconButton>
                                  <IconButton label={`حذف ${name}`} onClick={() => removeFolder(name)}><Trash2 aria-hidden="true" className="size-4" /></IconButton>
                                </>
                              ) : (
                                <span title="این دسته از قبل در پروژه وجود دارد و قفل است" className="px-2 text-[var(--text-secondary)]">
                                  <Lock aria-hidden="true" className="size-4" />
                                </span>
                              )}
                            </>
                          )}
                        </li>
                      )
                    })}
                  </ul>

                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      type="button"
                      data-new-folder-button
                      title="دستهٔ جدید (Alt+N یا Ctrl+Shift+N)"
                      icon={<FolderPlus aria-hidden="true" className="size-4" />}
                      onClick={addFolder}
                    >
                      دستهٔ جدید
                    </Button>
                    <span className="flex flex-wrap items-center gap-1 text-xs text-[var(--text-secondary)]" aria-label="میانبر ساخت دستهٔ جدید">
                      میانبر: <Kbd>Alt</Kbd> + <Kbd>N</Kbd> یا <Kbd>Ctrl</Kbd> + <Kbd>Shift</Kbd> + <Kbd>N</Kbd>
                    </span>
                  </div>
                  <details className="text-sm">
                    <summary className="cursor-pointer font-semibold">کلیدهای میان‌بر</summary>
                    <ul className="m-0 mt-2 grid list-none gap-2 p-0 text-[var(--text-secondary)]">
                      <li><Kbd>Alt</Kbd> + <Kbd>N</Kbd> یا <Kbd>Ctrl</Kbd> + <Kbd>Shift</Kbd> + <Kbd>N</Kbd> — ساخت دسته</li>
                      <li><Kbd>F2</Kbd> — تغییر نام دستهٔ انتخاب‌شده</li>
                      <li><Kbd>↑</Kbd> / <Kbd>↓</Kbd> — جابه‌جایی بین دسته‌ها؛ <Kbd>Enter</Kbd> — بازکردن دسته</li>
                      <li><Kbd>Backspace</Kbd> — رفتن به دستهٔ والد؛ <Kbd>Esc</Kbd> — لغو نام‌گذاری</li>
                    </ul>
                  </details>
                </section>

                <section aria-labelledby="article-folder-heading" className="grid gap-3 rounded-[var(--radius-md)] border border-[color-mix(in_srgb,var(--info)_35%,transparent)] bg-[color-mix(in_srgb,var(--info)_6%,var(--surface))] p-4">
                  <div className="flex items-start gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-[var(--radius-sm)] bg-[var(--surface)] text-[var(--info)]">
                      <FileText aria-hidden="true" className="size-5" />
                    </span>
                    <div className="min-w-0">
                      <h2 id="article-folder-heading" className="m-0 text-lg font-bold">
                        {collection === 'books' ? 'نام کتاب در آدرس' : 'نام مقاله در آدرس'}
                      </h2>
                      <p className="m-0 mt-1 text-sm leading-6 text-[var(--text-secondary)]">
                        {collection === 'books'
                          ? 'فایل index.md داخل همین پوشه می‌رود و این نام، آدرس کتاب است.'
                          : 'فایل index.md داخل همین پوشه می‌رود و این نام، آدرس مقاله است.'}
                      </p>
                    </div>
                  </div>
                  <Field label={collection === 'books' ? 'نام کتاب در آدرس' : 'نام مقاله در آدرس'} htmlFor="article-folder" required error={draft.folder && !folderValid ? 'فقط حرف انگلیسی کوچک، عدد، خط تیره و زیرخط مجاز است.' : undefined}>
                    <input
                      ref={articleFolderInputRef}
                      id="article-folder"
                      dir="ltr"
                      value={draft.folder}
                      placeholder="my-article"
                      onChange={(event) => changeArticleFolder(event.target.value, event.target.selectionStart ?? event.target.value.length)}
                      onBlur={() => update({ folder: normalizeSegment(draft.folder) })}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && canNext) {
                          event.preventDefault()
                          navigateStep(2)
                        }
                      }}
                      className={`${controlClassName} max-w-sm`}
                    />
                  </Field>
                  {overwrites && <p role="alert" className="m-0 text-sm text-[var(--danger)]">{collection === 'books' ? 'کتابی' : 'مقاله‌ای'} با همین آدرس از قبل وجود دارد؛ خروجی فایل‌ها آن را بازنویسی می‌کند.</p>}
                </section>

                <section aria-label="پیش‌نمایش نشانی و فایل" className="grid gap-2 rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface)] p-4">
                  <h3 className="m-0 text-sm font-bold">نشانی و فایل نهایی</h3>
                  <div dir="ltr" className="flex flex-wrap items-center gap-x-1 gap-y-2 break-all font-mono text-sm" aria-live="polite">
                    <span className="text-[var(--text-secondary)]">content</span><span aria-hidden="true">/</span>
                    <span className="text-[var(--text-secondary)]">{collection}</span><span aria-hidden="true">/</span>
                    {draft.path.map((segment, index) => (
                      <span key={`${segment}-${index}`} className="contents">
                        <span className="text-[var(--text-secondary)]">{segment}</span><span aria-hidden="true">/</span>
                      </span>
                    ))}
                    <span className="font-bold text-[var(--info)]">{draft.folder || 'نام-پوشه'}</span><span aria-hidden="true">/</span>
                    <span className="inline-flex items-center gap-1 text-[var(--text)]"><FileText aria-hidden="true" className="size-4 text-[var(--info)]" />index.md</span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                    <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-[var(--text-secondary)]" /> دسته‌های والد</span>
                    <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-[var(--info)]" /> نام مقاله یا کتاب</span>
                    <span className="inline-flex items-center gap-1"><FileText aria-hidden="true" className="size-3.5 text-[var(--info)]" /> فایل index.md</span>
                  </div>
                </section>
              </>
            )}
          </Card>
        </div>
      )}

      {/* ───────── 2. settings */}
      {draft.step === 2 && (
        <div key={draft.step} ref={stepCardRef} className="editor-step-enter">
          <Card className="grid gap-5">
            <section aria-label="عنوان مقاله" className="grid gap-3">
              <Field label="اسم مقاله (عنوان)" htmlFor="setting-title" required error={!titleValid ? 'برای ادامه، عنوان مقاله را بنویسید.' : undefined}>
                <input
                  id="setting-title"
                  autoFocus
                  value={draft.settings.title}
                  onChange={(event) => updateSettings({ title: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && titleValid) {
                      event.preventDefault()
                      navigateStep(3)
                    }
                  }}
                  className={`${controlClassName} min-h-14 text-lg font-semibold`}
                />
              </Field>
            </section>

            <section className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-light)] border-s-[3px] border-s-[var(--info)] bg-[var(--surface-alt)]">
              <button
                type="button"
                aria-expanded={draft.optionalSettingsExpanded}
                aria-controls="optional-article-settings"
                onClick={() => update({ optionalSettingsExpanded: !draft.optionalSettingsExpanded })}
                className="relative grid min-h-20 w-full grid-cols-[minmax(0,1fr)_2.5rem] items-center gap-3 overflow-hidden p-4 text-start text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--info)]"
              >
                <span className={`pointer-events-none absolute inset-x-0 bottom-0 h-9 bg-gradient-to-t from-[var(--surface-alt)] to-transparent transition-opacity duration-150 motion-reduce:transition-none ${draft.optionalSettingsExpanded ? 'opacity-0' : 'opacity-100'}`} aria-hidden="true" />
                <span className="relative z-[1] grid min-w-0 gap-2">
                  <span className="font-semibold">تنظیمات بیشتر (اختیاری)</span>
                  <span className="flex max-h-12 min-h-6 flex-wrap items-center gap-1.5 overflow-hidden text-xs text-[var(--text-secondary)]">
                    {draft.settings.tags.length || draft.settings.cover || coverName || draft.settings.lang ? (
                      <>
                        {draft.settings.tags.length > 0 && <Badge>{draft.settings.tags.length.toLocaleString('fa-IR')} برچسب</Badge>}
                        {draft.settings.suggestions.length > 0 && <Badge>{draft.settings.suggestions.length.toLocaleString('fa-IR')} پیشنهاد</Badge>}
                        {draft.settings.description && <Badge>توضیح</Badge>}
                        {(draft.settings.cover || coverName) && <Badge tone="success">کاور</Badge>}
                        {draft.settings.lang && <span dir="ltr"><Badge>{draft.settings.lang}</Badge></span>}
                        {draft.settings.dir && <Badge>{draft.settings.dir === 'rtl' ? 'راست‌چین' : 'چپ‌چین'}</Badge>}
                        {draft.settings.readingTime && <Badge>{draft.settings.readingTime} دقیقه</Badge>}
                        {draft.settings.hidden && <Badge tone="warning">پنهان</Badge>}
                      </>
                    ) : (
                      <span className="line-clamp-2">برچسب‌ها، پیشنهادهای جست‌وجو، توضیح، زبان، کاور …</span>
                    )}
                  </span>
                </span>
                <span className="relative z-[1] grid size-10 place-items-center rounded-full border border-[var(--border-light)] bg-[var(--surface)] text-[var(--text-secondary)]" aria-hidden="true">
                  <ArrowRight className={`size-4 rotate-90 transition-transform duration-150 motion-reduce:transition-none ${draft.optionalSettingsExpanded ? 'rotate-[270deg]' : ''}`} />
                </span>
              </button>

              <div
                id="optional-article-settings"
                ref={optionalSettingsRef}
                aria-hidden={!draft.optionalSettingsExpanded}
                className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${draft.optionalSettingsExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
              >
                <div className="min-h-0 overflow-hidden">
                  <div className="grid gap-5 border-t border-[var(--border-light)] p-4">
                    <fieldset className="grid min-w-0 gap-4 border-0 p-0">
                      <legend className="mb-1 text-sm font-bold">جست‌وجو و برچسب</legend>
                      <Field label="برچسب‌ها" htmlFor="setting-tags" hint="یک برچسب بنویسید و Enter بزنید؛ پیشنهادها از برچسب‌های سایت می‌آیند.">
                        <div className="flex min-h-11 flex-wrap items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--surface)] p-2">
                          {draft.settings.tags.map((tag) => (
                            <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-alt)] px-2 py-1 text-sm">
                              {tag}
                              <IconButton label={`حذف برچسب ${tag}`} onClick={() => updateSettings({ tags: draft.settings.tags.filter((item) => item !== tag) })} className="size-8 min-h-8">
                                <X aria-hidden="true" className="size-3.5" />
                              </IconButton>
                            </span>
                          ))}
                          <input
                            id="setting-tags"
                            list="existing-article-tags"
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
                            className={`${controlClassName} min-w-40 flex-1 border-0 bg-transparent px-1 py-1`}
                          />
                          <datalist id="existing-article-tags">{existingTags.map((tag) => <option key={tag} value={tag} />)}</datalist>
                        </div>
                      </Field>

                      <Field label="پیشنهادهای جست‌وجو" htmlFor="setting-suggestions" hint={`${draft.settings.suggestions.length.toLocaleString('fa-IR')} عبارت`}>
                        <textarea
                          id="setting-suggestions"
                          rows={4}
                          value={draft.settings.suggestions.join('\n')}
                          placeholder="هر خط یک عبارت پیشنهادی"
                          onChange={(event) => updateSettings({ suggestions: event.target.value.split('\n').map((line) => line.trim()).filter(Boolean) })}
                          className={controlClassName}
                        />
                        <span className="text-xs text-[var(--text-secondary)]">{draft.settings.suggestions.length.toLocaleString('fa-IR')} خط</span>
                      </Field>

                      <Field label="توضیح" htmlFor="setting-description" hint={`${draft.settings.description.length.toLocaleString('fa-IR')} از ۱۶۰ نویسه`}>
                        <textarea
                          id="setting-description"
                          rows={2}
                          maxLength={160}
                          value={draft.settings.description}
                          onChange={(event) => updateSettings({ description: event.target.value })}
                          className={controlClassName}
                        />
                        <span className="text-xs text-[var(--text-secondary)]">{draft.settings.description.length.toLocaleString('fa-IR')} / ۱۶۰</span>
                      </Field>
                    </fieldset>

                    <fieldset className="grid min-w-0 gap-4 border-0 border-t border-[var(--border-light)] p-0 pt-4 sm:grid-cols-2">
                      <legend className="mb-1 text-sm font-bold">زبان و جهت</legend>
                      <Field label="زبان" htmlFor="setting-lang">
                        <select
                          id="setting-lang"
                          dir="ltr"
                          value={draft.settings.lang}
                          onChange={(event) => {
                            const lang = event.target.value as ArticleSettings['lang']
                            updateSettings({ lang, dir: lang === 'fa' || lang === 'ar' ? 'rtl' : lang === 'en' ? 'ltr' : '' })
                          }}
                          className={controlClassName}
                        >
                          <option value="">پیش‌فرض (نوشته نشود)</option>
                          <option value="fa">fa</option>
                          <option value="en">en</option>
                          <option value="ar">ar</option>
                        </select>
                      </Field>
                      <Field label="جهت نوشتار" htmlFor="setting-dir" hint="پس از انتخاب زبان، جهت پیشنهادی به‌طور خودکار تنظیم می‌شود؛ می‌توانید تغییرش دهید.">
                        <select id="setting-dir" value={draft.settings.dir} onChange={(event) => updateSettings({ dir: event.target.value as ArticleSettings['dir'] })} className={controlClassName}>
                          <option value="">پیش‌فرض</option>
                          <option value="rtl">راست‌به‌چپ</option>
                          <option value="ltr">چپ‌به‌راست</option>
                        </select>
                      </Field>
                    </fieldset>

                    <fieldset className="grid min-w-0 gap-4 border-0 border-t border-[var(--border-light)] p-0 pt-4">
                      <legend className="mb-1 text-sm font-bold">کاور</legend>
                      <Field label="نشانی عکس کاور" htmlFor="setting-cover" hint="می‌توانید نشانی اینترنتی وارد کنید یا فایل تصویر انتخاب کنید.">
                        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                          <input
                            id="setting-cover"
                            dir="ltr"
                            value={draft.settings.cover}
                            placeholder="https://…"
                            onChange={(event) => updateSettings({ cover: event.target.value })}
                            className={controlClassName}
                          />
                          <label className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--info)]">
                            انتخاب فایل
                            <input type="file" hidden accept="image/*" onChange={(event) => { chooseCover(event.target.files?.[0]); event.target.value = '' }} />
                          </label>
                        </div>
                      </Field>
                      {(coverName || draft.settings.cover) && (
                        <div className="flex flex-wrap items-center gap-3">
                          <img
                            src={coverName ? assets[coverName]?.url : draft.settings.cover}
                            alt="پیش‌نمایش کاور"
                            className="size-20 rounded-[var(--radius-md)] border border-[var(--border-light)] object-cover"
                          />
                          <span dir="ltr" className="min-w-0 break-all text-sm text-[var(--text-secondary)]">{coverName ?? draft.settings.cover}</span>
                          {coverName && <IconButton label="حذف فایل کاور" onClick={() => chooseCover(undefined)}><X aria-hidden="true" className="size-4" /></IconButton>}
                        </div>
                      )}
                      <Field label="نشانی ویدیوی کاور" htmlFor="setting-embed">
                        <input id="setting-embed" dir="ltr" value={draft.settings.coverEmbed} placeholder="https://youtu.be/…" onChange={(event) => updateSettings({ coverEmbed: event.target.value })} className={controlClassName} />
                      </Field>
                    </fieldset>

                    <fieldset className="grid min-w-0 gap-4 border-0 border-t border-[var(--border-light)] p-0 pt-4 sm:grid-cols-2">
                      <legend className="mb-1 text-sm font-bold">انتشار</legend>
                      <Field label="زمان مطالعه (دقیقه)" htmlFor="setting-reading">
                        <input id="setting-reading" type="number" min={1} value={draft.settings.readingTime} onChange={(event) => updateSettings({ readingTime: event.target.value })} className={controlClassName} />
                      </Field>
                      <label className="flex min-h-11 items-center gap-2 text-sm">
                        <input type="checkbox" checked={draft.settings.hidden} onChange={(event) => updateSettings({ hidden: event.target.checked })} className={checkboxClassName} />
                        در فهرست منتشرشده نمایش داده نشود (<code dir="ltr">show: false</code>)
                      </label>
                    </fieldset>

                    <div className="flex justify-start">
                      <Button type="button" variant="ghost" onClick={() => update({ optionalSettingsExpanded: false })}>
                        جمع کردن
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </Card>
        </div>
      )}

      {/* ───────── 3. writing */}
      {draft.step === 3 && (
        <div key={draft.step} ref={stepCardRef} className="editor-step-enter">
          <Card className="grid gap-5">
            <EditorStepHeading step={3} />
            <p className="m-0 text-sm leading-6 text-[var(--text-secondary)]">
              برای ویرایش، روی هر بخش از پیش‌نمایش کلیک کنید؛ دکمه‌های بالای صفحه ابزارهای نوشتن را در دسترس می‌گذارند.
            </p>
            <MarkdownEditor value={draft.body} onChange={(body) => update({ body })} previewValue={previewBody} fullMarkdown={markdown} articles={articles} registerFile={registerFile} />
          </Card>
        </div>
      )}

      {/* ───────── 4. export */}
      {draft.step === 4 && collection && (
        <div key={draft.step} ref={stepCardRef} className="editor-step-enter">
        <Card className="grid gap-4">
          <EditorStepHeading step={4} />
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
            <Button type="button" variant="primary" icon={<Download aria-hidden="true" className="size-4" />} onClick={() => void download()} disabled={!titleValid}>
              دانلود {zipFileName(draft.folder)}
            </Button>
            <Button type="button" icon={<Copy aria-hidden="true" className="size-4" />} onClick={() => void copyMarkdown()}>
              کپی متن index.md
            </Button>
          </div>
          <details>
            <summary className="cursor-pointer text-sm font-semibold">دیدن متن index.md</summary>
            <pre dir="auto" className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded-[var(--radius-md)] border border-[var(--border-light)] bg-[var(--surface)] p-4 text-sm leading-7">{markdown}</pre>
          </details>
        </Card>
        </div>
      )}

      <footer className="sticky bottom-0 z-30 -mx-4 mt-6 border-t border-[var(--border-light)] bg-[color-mix(in_srgb,var(--surface)_90%,transparent)] px-4 pt-3 backdrop-blur sm:-mx-6 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button type="button" icon={<ArrowRight aria-hidden="true" className="size-4" />} onClick={() => window.history.back()} disabled={draft.step === 1}>
            مرحلهٔ قبل
          </Button>
          {draft.step < 4 ? (
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-3">
              {!canNext && <p role="status" className="m-0 text-sm text-[var(--danger)]">{nextReason}</p>}
              <Button type="button" variant="primary" icon={<ArrowLeft aria-hidden="true" className="size-4" />} iconPosition="end" disabled={!canNext} onClick={() => navigateStep((draft.step + 1) as Draft['step'])}>
                مرحلهٔ بعد
              </Button>
            </div>
          ) : (
            <Button type="button" variant="secondary" icon={<Trash2 aria-hidden="true" className="size-4" />} onClick={() => setConfirmStartOver(true)}>
              شروع از نو
            </Button>
          )}
        </div>
      </footer>

      <Modal
        title="شروع پیش‌نویس تازه"
        open={confirmStartOver}
        onClose={() => setConfirmStartOver(false)}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="danger" onClick={startOver}>بله، شروع از نو</Button>
            <Button type="button" onClick={() => setConfirmStartOver(false)}>انصراف</Button>
          </div>
        }
      >
        <p className="m-0 text-sm leading-6 text-[var(--text-secondary)]">عنوان، متن و فایل‌های انتخاب‌شده پاک می‌شوند. این کار قابل بازگشت نیست.</p>
      </Modal>
      <ToastContainer rtl position="bottom-center" theme={toastTheme} />
    </main>
    </>
  )
}
