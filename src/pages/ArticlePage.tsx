import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, BookOpen, ChevronLeft, ShieldAlert } from 'lucide-react'
import type { ArticleMeta } from '../lib/types'
import { fetchBookPage, siteCollections, type CollectionId, type SiteCollection } from '../lib/collections'
import { parsePageParam } from '../lib/bookPages'
import { BookPagination } from '../components/BookPagination'
import { BookSearch } from '../components/BookSearch'
import { SourcesAccordion } from '../components/SourcesAccordion'
import { buildToc } from '../lib/toc'
import { FIND_END_PARAM, FIND_INDEX_PARAM, FIND_PARAM, parseOccurrence } from '../lib/contentSearch'
import { useFindInPage } from '../lib/findInPage'
import { usePageMeta } from '../lib/usePageMeta'
import siteConfig from '../site.config'
import { ArticleSidebar } from '../components/ArticleSidebar'
import { ArticleToc } from '../components/ArticleToc'
import { CoverMedia } from '../components/CoverMedia'
import { MarkdownRenderer } from '../components/MarkdownRenderer'
import { ArticleLayout } from '../layouts'
import { Basmala } from '../components/Basmala'
import { IncompleteNotice } from '../components/IncompleteNotice'
import { TelegramCopy } from '../components/TelegramCopy'
import { SelectionCopyMenu } from '../components/SelectionCopyMenu'
import { SummaryButton } from '../components/SummaryButton'
import { BlockSelection } from '../components/BlockSelection'
import { HiddenArticlePage } from './HiddenArticlePage'
import { NotFoundPage } from './NotFoundPage'
import { confirmAdultAccess, useAdultAccess } from '../lib/adultAccess'
import { resolveHeadingTarget } from '../lib/headingTarget'
import { parseVideoHash } from '../lib/videoLink'
import { VIDEO_SELECTOR, openAncestors, seekToVideo } from '../lib/videoSeek'

interface FolderPageData {
  title: string
}

const folderPageConfigs = import.meta.glob<{ default: FolderPageData }>('../../content/folder-pages/**/*.json', {
  eager: true,
})

function folderPageTitle(collection: CollectionId, path: string): string | undefined {
  const key = `../../content/folder-pages/${collection}/${path}.json`
  return folderPageConfigs[key]?.default.title
}

function AdultContentGate({ onYes }: { onYes: () => void }) {
  return (
    <main
      dir="rtl"
      lang="fa"
      className="fixed inset-0 z-[100] flex min-h-screen items-center justify-center overflow-y-auto bg-[var(--bg)] px-4 py-8 text-[var(--text)]"
    >
      <section className="surface-card w-full max-w-lg p-6 text-center sm:p-9">
        <div className="mx-auto mb-5 flex size-16 items-center justify-center rounded-full bg-[var(--surface-alt)]">
          <ShieldAlert aria-hidden="true" className="size-9 text-[var(--brand)]" />
        </div>

        <p className="mb-3 text-sm font-bold text-[var(--brand)]">هشدار محتوای +۱۸</p>
        <h1 className="mb-4 text-2xl font-extrabold">این مقاله برای افراد زیر ۱۸ سال مناسب نیست</h1>
        <p className="text-sm leading-8 text-[var(--text-secondary)]">
          اگر زیر ۱۸ سال هستید، لطفاً «خیر» را انتخاب کنید تا به صفحهٔ اصلی برگردید. با انتخاب «بله» تأیید می‌کنید که ۱۸
          سال یا بیشتر دارید.
        </p>

        <div className="mt-7 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={onYes}
            className="rounded-xl bg-[var(--brand)] px-5 py-3 font-semibold text-[var(--brand-contrast)] transition-opacity hover:opacity-90"
          >
            بله، ۱۸ سال یا بیشتر دارم
          </button>
          <Link
            to="/"
            className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-alt)] px-5 py-3 font-semibold text-[var(--text)] no-underline transition-colors hover:bg-[var(--surface-strong)]"
          >
            خیر، بازگشت به خانه
          </Link>
        </div>

        <p className="mt-5 text-xs text-[var(--muted)]">
          انتخاب شما در این مرورگر ذخیره می‌شود. این تأیید، سن واقعی را احراز نمی‌کند.
        </p>
      </section>
    </main>
  )
}

function formatDate(date: string) {
  return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium' }).format(new Date(`${date}T12:00:00`))
}

function ReadingProgress() {
  const [progress, setProgress] = useState(0)
  useEffect(() => {
    const update = () => {
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight
      setProgress(maxScroll > 0 ? Math.min(100, Math.max(0, (window.scrollY / maxScroll) * 100)) : 0)
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [])
  return (
    <div aria-hidden="true" className="fixed inset-x-0 top-0 z-50 h-1 bg-transparent">
      <div className="h-full bg-[var(--brand-bright)] transition-[width]" style={{ width: `${progress}%` }} />
    </div>
  )
}

function RelatedArticles({ article, collection }: { article: ArticleMeta; collection: SiteCollection }) {
  const adultConfirmed = useAdultAccess()
  const related = collection.items
    .filter((item) => item.slug !== article.slug)
    .map((item) => ({ article: item, score: item.tags.filter((tag) => article.tags.includes(tag)).length }))
    .sort((first, second) => second.score - first.score || second.article.date.localeCompare(first.article.date))
  const shared = related.some((item) => item.score > 0)
  const items = (shared ? related.filter((item) => item.score > 0) : related).slice(0, 4).map((item) => item.article)
  if (!items.length) return null

  return (
    <section aria-labelledby="related-heading" className="surface-card mt-6 p-5 sm:p-7">
      <h2 id="related-heading" className="mb-4 flex items-center gap-2 text-start text-lg font-bold">
        <BookOpen aria-hidden="true" className="size-5 text-[var(--brand)]" />
        {collection.text.related}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {items.map((item) => (
          <Link
            key={item.slug}
            to={`${collection.route}/${item.slug}`}
            className="line-clamp-2 rounded-[var(--radius-sm)] border border-transparent bg-[var(--surface-alt)] p-4 text-start text-sm leading-6 text-[var(--text)] no-underline hover:border-[var(--border-strong)] hover:bg-[var(--surface-strong)]"
          >
            {item.adult && !adultConfirmed ? 'مقالهٔ +۱۸ — محتوای محدودشده' : item.title}
          </Link>
        ))}
      </div>
    </section>
  )
}

/** One item page within a top-level category. */
export function ArticlePage({
  collection: collectionId = 'media',
  articleSlug,
  requestedPage,
}: {
  collection?: CollectionId
  articleSlug?: string
  requestedPage?: string
}) {
  const collection = siteCollections[collectionId]
  const { items: articles, bodies: articleBodies, route } = collection
  const params = useParams()
  const location = useLocation()
  const slug = articleSlug ?? params['*'] ?? params.slug ?? ''
  const pageParam = requestedPage ?? params.page
  const article = articles.find((item) => item.slug === slug)
  // Books only: /books/<slug>/<page> shows one page file (pages/<page>.md); without it the book's index.md.
  const pageNumber = collectionId === 'books' ? parsePageParam(pageParam) : undefined
  const pageMeta = pageNumber === undefined ? undefined : article?.pages?.find((item) => item.number === pageNumber)
  const bodyKey = pageNumber === undefined ? slug : `${slug}/${pageNumber}`
  const adultConfirmed = useAdultAccess()
  const bodyRef = useRef<HTMLDivElement>(null)
  const [bodyState, setBodyState] = useState<{ key: string; markdown?: string; error?: boolean } | null>(null)
  // The page (by its body key) whose blocks are being ticked for copying; null when the selection mode is off.
  const [selectingFor, setSelectingFor] = useState<string | null>(null)
  const markdown = bodyState?.key === bodyKey ? (bodyState.markdown ?? null) : null
  const bodyError =
    (bodyState?.key === bodyKey && bodyState.error === true) ||
    Boolean(article && pageNumber === undefined && !articleBodies[article.slug])
  const toc = useMemo(() => buildToc(markdown ?? ''), [markdown])
  const [searchParams] = useSearchParams()
  // Set by a content search on the home page: scroll to this text and highlight it.
  // The same works for a link made from a selected piece of text (SelectionCopyMenu): `find` is the text (or its
  // beginning), `e` the end of a long passage, `n` which occurrence.
  useFindInPage(
    searchParams.get(FIND_PARAM),
    markdown !== null,
    parseOccurrence(searchParams.get(FIND_INDEX_PARAM)),
    searchParams.get(FIND_END_PARAM),
  )
  const articleIndex = articles.findIndex((item) => item.slug === slug)

  const pageUrl = `${siteConfig.siteUrl}${route}/${bodyKey}`
  const pageTitle = article && pageNumber !== undefined ? `${article.title} — صفحه ${pageNumber}` : article?.title
  const imageUrl =
    article?.cover?.type === 'image'
      ? article.cover.url
      : article?.cover?.type === 'embed'
        ? article.cover.poster
        : undefined
  const jsonLd = useMemo(() => {
    if (!article) return undefined
    return [
      {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: pageTitle ?? article.title,
        description: article.description,
        datePublished: article.date,
        dateModified: article.updated,
        mainEntityOfPage: pageUrl,
        ...(imageUrl ? { image: new URL(imageUrl, siteConfig.siteUrl).toString() } : {}),
        publisher: { '@type': 'Organization', name: siteConfig.siteName },
      },
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'خانه', item: siteConfig.siteUrl },
          ...(collectionId === 'books'
            ? [
                {
                  '@type': 'ListItem',
                  position: 2,
                  name: collection.text.breadcrumb,
                  item: `${siteConfig.siteUrl}/books`,
                },
              ]
            : []),
          {
            '@type': 'ListItem',
            position: collectionId === 'books' ? 3 : 2,
            name: pageTitle ?? article.title,
            item: pageUrl,
          },
        ],
      },
    ]
  }, [article, collection, collectionId, imageUrl, pageTitle, pageUrl])

  usePageMeta({
    title: pageTitle ?? collection.text.notFoundTitle,
    description:
      article?.description ?? (collectionId === 'books' ? 'کتاب درخواستی پیدا نشد.' : 'مقاله‌ی درخواستی پیدا نشد.'),
    image: imageUrl,
    type: 'article',
    jsonLd,
  })

  useEffect(() => {
    if (!article || (article.adult === true && !adultConfirmed)) return
    if (pageNumber !== undefined && !pageMeta) return
    let cancelled = false
    const loading =
      pageNumber === undefined
        ? articleBodies[article.slug]?.().then((body) => body.default)
        : fetchBookPage(article.slug, pageNumber)
    if (!loading) return
    void loading.then(
      (text) => {
        if (!cancelled) setBodyState({ key: bodyKey, markdown: text })
      },
      () => {
        if (!cancelled) setBodyState({ key: bodyKey, error: true })
      },
    )
    return () => {
      cancelled = true
    }
  }, [article, adultConfirmed, articleBodies, bodyKey, pageNumber, pageMeta])

  useEffect(() => {
    // `#t=2m30s&v=2` is a link to a moment of a video, handled by the effect below, not a heading.
    if (!markdown || !location.hash || parseVideoHash(location.hash)) return
    let finished = false
    let flashTimeout = 0
    const fragment = location.hash.slice(1)
    let decodedFragment = fragment
    try {
      decodedFragment = decodeURIComponent(fragment)
    } catch {
      // Keep the literal fragment when it contains malformed percent-encoding.
    }
    const body = bodyRef.current
    if (!body) return
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const scrollToTarget = () => {
      const headings = [...body.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')].map((heading) => ({
        id: heading.id,
        text: heading.textContent ?? '',
      }))
      const id = resolveHeadingTarget(decodedFragment, headings)
      const target = id
        ? [...body.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')].find((heading) => heading.id === id)
        : null
      if (!target || finished) return
      finished = true
      // A heading inside a closed accordion / spoiler is opened first, or there would be nothing to scroll to.
      openAncestors(target)
      target.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'start' })
      target.classList.remove('article-heading-flash')
      void target.offsetWidth
      target.classList.add('article-heading-flash')
      flashTimeout = window.setTimeout(() => target.classList.remove('article-heading-flash'), 2000)
      observer.disconnect()
      window.clearTimeout(deadline)
    }
    const observer = new MutationObserver(scrollToTarget)
    observer.observe(body, { childList: true, subtree: true })
    const deadline = window.setTimeout(() => observer.disconnect(), 5000)
    scrollToTarget()
    return () => {
      window.clearTimeout(deadline)
      window.clearTimeout(flashTimeout)
      observer.disconnect()
      body.querySelectorAll('.article-heading-flash').forEach((heading) => {
        heading.classList.remove('article-heading-flash')
      })
    }
  }, [bodyKey, location.hash, markdown])

  // A link to a moment of a video (`#t=2m30s`, `#t=2:30&v=2`): go to that video on this page and play it from there.
  // `location.key` changes with every followed link, so following the same link again plays it again.
  useEffect(() => {
    const link = parseVideoHash(location.hash)
    const body = bodyRef.current
    if (!markdown || !link || !body) return
    let finished = false
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const attempt = () => {
      const target = body.querySelectorAll<HTMLElement>(VIDEO_SELECTOR)[link.index]
      if (!target || finished) return
      finished = true
      observer.disconnect()
      window.clearTimeout(deadline)
      openAncestors(target)
      target.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'center' })
      seekToVideo(target, link.seconds)
    }
    const observer = new MutationObserver(attempt)
    observer.observe(body, { childList: true, subtree: true })
    const deadline = window.setTimeout(() => observer.disconnect(), 5000)
    attempt()
    return () => {
      window.clearTimeout(deadline)
      observer.disconnect()
    }
  }, [bodyKey, location.hash, location.key, markdown])

  if (!article)
    return collection.hidden.includes(slug) ? <HiddenArticlePage slug={slug} basePath={route} /> : <NotFoundPage />
  // An address like /books/x/999 or /books/x/abc for a page that does not exist.
  if (pageParam !== undefined && !pageMeta) return <NotFoundPage />

  if (article.adult === true && !adultConfirmed) {
    return <AdultContentGate onYes={confirmAdultAccess} />
  }

  const previous = articleIndex > 0 ? articles[articleIndex - 1] : undefined
  const next = articleIndex >= 0 ? articles[articleIndex + 1] : undefined
  const tocReady = markdown !== null && toc.length > 0
  const slugSegments = slug.split('/').filter(Boolean)

  return (
    <>
      <ReadingProgress />
      <ArticleLayout sidebar={<ArticleSidebar articles={articles} article={article} collection={collection} />}>
        <article className="article-card text-[var(--text)]">
          {/* A book also gets a small «search in this book» button on the same row, so it costs no extra height. */}
          <div className="relative mb-4 flex items-start justify-between gap-3">
            <nav
              aria-label="مسیر صفحه"
              className="flex min-w-0 flex-wrap items-center gap-1 text-xs text-[var(--muted)]"
            >
              <Link to="/" className="text-[var(--text-secondary)] no-underline hover:text-[var(--brand)]">
                خانه
              </Link>
              <ChevronLeft aria-hidden="true" className="size-3 ltr:rotate-180" />
              <Link
                to={collection.route}
                className="text-[var(--text-secondary)] no-underline hover:text-[var(--brand)]"
              >
                {collection.text.breadcrumb}
              </Link>
              {slugSegments.map((segment, index) => {
                const parentPath = slugSegments.slice(0, index + 1).join('/')
                const isArticle = index === slugSegments.length - 1
                return (
                  <span key={parentPath} className="contents">
                    <ChevronLeft aria-hidden="true" className="size-3 ltr:rotate-180" />
                    {isArticle ? (
                      pageNumber === undefined ? (
                        <span aria-current="page" className="max-w-full truncate">
                          {article.title}
                        </span>
                      ) : (
                        <Link
                          to={`${route}/${slug}`}
                          className="max-w-[12rem] truncate text-[var(--text-secondary)] no-underline hover:text-[var(--brand)]"
                        >
                          {article.title}
                        </Link>
                      )
                    ) : (
                      <Link
                        to={`${route}/${parentPath}`}
                        className="text-[var(--text-secondary)] no-underline hover:text-[var(--brand)]"
                      >
                        {folderPageTitle(collectionId, parentPath) ||
                          collection.folderNames[parentPath] ||
                          segment.replace(/[-_]+/g, ' ')}
                      </Link>
                    )}
                  </span>
                )
              })}
              {pageNumber !== undefined && (
                <>
                  <ChevronLeft aria-hidden="true" className="size-3 ltr:rotate-180" />
                  <span aria-current="page">صفحه {pageNumber.toLocaleString('fa-IR')}</span>
                </>
              )}
            </nav>
            {collectionId === 'books' && <BookSearch bookSlug={slug} pages={article.pages} />}
          </div>

          <div className="mb-5">
            <SummaryButton url={pageUrl} kind={collectionId === 'books' ? 'books' : 'media'} />
          </div>

          {pageNumber === undefined ? (
            <>
              <h1 className="article-title mb-5">{article.title}</h1>
              <div className="article-meta mb-6 grid grid-cols-[repeat(auto-fit,minmax(4.5rem,1fr))] gap-3 border-b border-[var(--border-light)] pb-5 text-start sm:gap-8">
                <MetaValue label="تاریخ انتشار" value={formatDate(article.date)} />
                {article.updated !== article.date && (
                  <MetaValue label="به‌روزرسانی" value={formatDate(article.updated)} />
                )}
                <MetaValue label="زمان مطالعه" value={`${article.readingTime} دقیقه`} />
              </div>

              {/* The cover picture belongs to the list cards (and link previews); the article starts with its own text.
                  A playable cover (video, audio, YouTube…) is still shown, because that is content. */}
              {article.cover && article.cover.type !== 'image' && (
                <div className="article-cover">
                  <CoverMedia cover={article.cover} title={article.title} />
                </div>
              )}

              <Basmala />
            </>
          ) : null}

          {tocReady && <ArticleToc items={toc} variant="box" />}

          <div ref={bodyRef} className="article-lang" lang={article.lang} dir={article.dir}>
            {bodyError && (
              <p role="alert" className="text-[var(--danger)]">
                بارگذاری متن مقاله ممکن نشد.
              </p>
            )}
            {markdown === null && !bodyError && (
              <div aria-busy="true" className="my-6 grid gap-4">
                <div className="h-6 w-2/5 animate-pulse rounded-[var(--radius-sm)] bg-[var(--surface-strong)]" />
                <div className="h-4 animate-pulse rounded-[var(--radius-sm)] bg-[var(--surface-strong)]" />
                <div className="h-4 w-5/6 animate-pulse rounded-[var(--radius-sm)] bg-[var(--surface-strong)]" />
              </div>
            )}
            {markdown !== null && <MarkdownRenderer markdown={markdown} className="[&_h2]:scroll-mt-24" />}
          </div>

          {markdown !== null && (
            <TelegramCopy markdown={markdown} bodyRef={bodyRef} pageUrl={pageUrl} onSelectMode={() => setSelectingFor(bodyKey)} />
          )}
          {markdown !== null && (
            <BlockSelection
              key={bodyKey}
              bodyRef={bodyRef}
              markdown={markdown}
              pageUrl={pageUrl}
              active={selectingFor === bodyKey}
              onClose={() => setSelectingFor(null)}
            />
          )}
          {markdown !== null && <SelectionCopyMenu bodyRef={bodyRef} articleUrl={pageUrl} />}

          {/* `sources:` of the frontmatter: one closed accordion at the end of the article (for a book: of its introduction). */}
          {markdown !== null && pageNumber === undefined && article.sources && (
            <SourcesAccordion sources={article.sources} />
          )}

          {collectionId === 'books' && (
            <BookPagination bookPath={`${route}/${slug}`} pages={article.pages} current={pageNumber ?? null} />
          )}

          {article.incomplete && markdown !== null && pageNumber === undefined && (
            <IncompleteNotice title={article.title} />
          )}

          {pageNumber === undefined && article.suggestions.length > 0 && (
            <section aria-labelledby="questions-heading" className="mt-8 border-t border-[var(--border-light)] pt-5">
              <h2 id="questions-heading" className="mb-3 text-start text-base font-bold">
                پرسش‌های مرتبط
              </h2>
              <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                {article.suggestions.map((suggestion) => (
                  <li
                    key={suggestion}
                    className="rounded-[var(--radius-sm)] bg-[var(--surface-alt)] px-3 py-2 text-start text-sm text-[var(--text-secondary)]"
                  >
                    {suggestion}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {pageNumber === undefined && article.tags.length > 0 && (
            <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-[var(--border-light)] pt-5">
              <span className="text-sm font-semibold">برچسب‌ها:</span>
              {article.tags.map((tag) => (
                <span key={tag} className="article-tag px-2.5 py-1 text-xs transition-colors">
                  {tag}
                </span>
              ))}
            </div>
          )}
        </article>

        {pageNumber === undefined && <RelatedArticles article={article} collection={collection} />}
        <nav aria-label="پیمایش مقاله‌ها" className="mt-4 grid gap-3 sm:grid-cols-2">
          {previous ? <ArticleNavItem article={previous} direction="previous" collection={collection} /> : <span />}
          {next ? <ArticleNavItem article={next} direction="next" collection={collection} /> : <span />}
        </nav>
      </ArticleLayout>
    </>
  )
}

function MetaValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <span className="mb-1 block text-[10px] text-[var(--muted)] sm:text-xs">{label}</span>
      <span className="block truncate text-xs text-[var(--text)] sm:text-sm">{value}</span>
    </div>
  )
}

function ArticleNavItem({
  article,
  direction,
  collection,
}: {
  article: ArticleMeta
  direction: 'previous' | 'next'
  collection: SiteCollection
}) {
  // The list is sorted newest → oldest, so "previous" is the newer article.
  const label = direction === 'previous' ? collection.text.newer : collection.text.older
  const adultConfirmed = useAdultAccess()
  return (
    <Link
      to={`${collection.route}/${article.slug}`}
      className="surface-card flex min-w-0 items-center gap-3 p-4 text-start no-underline hover:border-[var(--brand)]"
    >
      {direction === 'previous' && (
        <ArrowLeft aria-hidden="true" className="size-4 shrink-0 text-[var(--brand)] rtl:rotate-180" />
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-[var(--muted)]">{label}</span>
        <span className="mt-1 line-clamp-2 block text-sm font-semibold text-[var(--text)]">
          {article.adult && !adultConfirmed ? 'مقالهٔ +۱۸ — محتوای محدودشده' : article.title}
        </span>
      </span>
      {direction === 'next' && (
        <ArrowLeft aria-hidden="true" className="size-4 shrink-0 rotate-180 text-[var(--brand)] rtl:rotate-0" />
      )}
    </Link>
  )
}
