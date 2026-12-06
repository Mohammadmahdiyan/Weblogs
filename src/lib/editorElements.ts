import { emojis } from '../emojis/emojis.ts'
import { honorifics } from './honorifics.ts'
import { videoLinkHash } from './videoLink.ts'

/**
 * Every element of the article text, as a button of the editor (`/editor`): what it asks for, and the Markdown it
 * makes. Adding an element = adding an entry here; the editor draws the buttons and the forms by itself.
 * Anything that takes a picture, a video or a sound takes BOTH an address (`https://…`) and a file from the computer
 * (`media`): a file is put next to `index.md` in the zip and written as `./name`.
 */

export type FieldType = 'text' | 'textarea' | 'number' | 'select' | 'checkbox' | 'media' | 'medias' | 'article' | 'emoji' | 'emojis'

export interface Field {
  name: string
  label: string
  type: FieldType
  required?: boolean
  placeholder?: string
  hint?: string
  options?: readonly { value: string; label: string }[]
  /** The value the form starts with. The text that is selected in the editor fills a field named `text`. */
  initial?: string
  /** For `media` / `medias`: what the file picker accepts. */
  accept?: string
}

export type Values = Record<string, string>

export type ElementAction =
  /** Writes `before` and `after` around the selection (or the placeholder). */
  | { type: 'wrap'; before: string; after: string; placeholder: string }
  /** Puts the prefix in front of every selected line (`index` counts from 0). */
  | { type: 'prefix'; prefix: (index: number) => string }
  /** Inserts the text as it is. */
  | { type: 'snippet'; text: string }
  /** Asks for the fields, then inserts what `build` returns. */
  | { type: 'dialog'; fields: readonly Field[]; build: (values: Values) => string }

export type GroupId = 'text' | 'heading' | 'block' | 'link' | 'media' | 'embed' | 'structure'

export interface EditorElement {
  id: string
  group: GroupId
  label: string
  hint?: string
  action: ElementAction
}

export const GROUP_LABELS: Record<GroupId, string> = {
  text: 'متن',
  heading: 'عنوان',
  block: 'بلوک',
  link: 'لینک',
  media: 'رسانه',
  embed: 'جاسازی',
  structure: 'ساختار',
}

// ───────────────────────────── helpers

/** `{a="x" b="y" flag}`: empty values are left out; a quote inside a value would end it, so it becomes `'`. */
export function attributes(values: Record<string, string | boolean | undefined>): string {
  const parts = Object.entries(values)
    .filter(([, value]) => value !== undefined && value !== '' && value !== false)
    .map(([key, value]) => (value === true ? key : `${key}="${String(value).trim().replace(/"/g, "'").replace(/\s+/g, ' ')}"`))
  return parts.length > 0 ? `{${parts.join(' ')}}` : ''
}

const lines = (value: string): string[] =>
  value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

/** `heading` text → the part after `#` of an internal link (spaces become hyphens, as in the heading's id). */
const anchor = (heading: string): string => (heading.trim() ? `#${heading.trim().replace(/\s+/g, '-')}` : '')

const yesNo = (value: string | undefined): boolean => value === 'true'

const options = (...entries: [value: string, label: string][]) => entries.map(([value, label]) => ({ value, label }))

const SIZES = options(['متوسط', 'متوسط'], ['کوچک', 'کوچک'], ['بزرگ', 'بزرگ'])
const PLACEMENTS = options(['بالا', 'بالا'], ['وسط', 'وسط'], ['پایین', 'پایین'])

/** Used by `build` of the elements that take an article of the site (`type: 'article'` values are already `/media/slug`). */
const linkTo = (kind: string, url: string, article: string, heading: string): string =>
  kind === 'article' ? `${article}${anchor(heading)}` : url.trim()

// ───────────────────────────── the elements

export const EDITOR_ELEMENTS: readonly EditorElement[] = [
  // ── text
  { id: 'bold', group: 'text', label: 'پررنگ', hint: '**متن**', action: { type: 'wrap', before: '**', after: '**', placeholder: 'متن پررنگ' } },
  { id: 'italic', group: 'text', label: 'کج', hint: '*متن*', action: { type: 'wrap', before: '*', after: '*', placeholder: 'متن کج' } },
  { id: 'strike', group: 'text', label: 'خط‌خورده', hint: '~~متن~~', action: { type: 'wrap', before: '~~', after: '~~', placeholder: 'متن' } },
  { id: 'code', group: 'text', label: 'کد', hint: '`کد`', action: { type: 'wrap', before: '`', after: '`', placeholder: 'کد' } },
  {
    id: 'spoiler',
    group: 'text',
    label: 'سانسور',
    hint: '||متن||',
    action: {
      type: 'dialog',
      fields: [{ name: 'text', label: 'متن سانسور', type: 'text', placeholder: 'متن قابل سانسور' }],
      build: (v) => buildSpoiler(v.text ?? '', 'default'),
    },
  },
  {
    id: 'small',
    group: 'text',
    label: 'متن کوچک',
    hint: '((متن))(سایز، قرارگیری)',
    action: {
      type: 'dialog',
      fields: [
        { name: 'text', label: 'متن', type: 'text', required: true },
        { name: 'size', label: 'اندازه', type: 'select', options: SIZES },
        { name: 'placement', label: 'قرارگیری', type: 'select', options: PLACEMENTS },
      ],
      build: (v) => {
        const extra = [v.size && v.size !== 'متوسط' ? `سایز: ${v.size}` : '', v.placement && v.placement !== 'بالا' ? `قرارگیری: ${v.placement}` : ''].filter(Boolean)
        return `((${v.text.trim()}))${extra.length > 0 ? `(${extra.join('، ')})` : ''}`
      },
    },
  },
  {
    id: 'sticker',
    group: 'text',
    label: 'استیکر',
    hint: 'ایموجی ثبت‌شده',
    action: {
      type: 'dialog',
      fields: [{ name: 'emoji', label: 'استیکرها', type: 'emojis', required: true }],
      build: (v) =>
        v.emoji
          .split('\n')
          .map((item) => item.trim())
          .filter(Boolean)
          .map((item) => (item.startsWith('./') ? `![استیکر](${item})` : item))
          .join(''),
    },
  },
  {
    id: 'honorific',
    group: 'text',
    label: 'دعا و لقب',
    hint: '(ص) (ع) (جل جلاله)',
    action: {
      type: 'dialog',
      fields: [
        {
          name: 'sign',
          label: 'دعا و لقب',
          type: 'select',
          options: Object.entries(honorifics).map(([sign, honorific]) => ({
            value: sign,
            label: `${sign} — ${honorific.label}`,
          })),
        },
      ],
      build: (v) => `(${v.sign || 'ص'})`,
    },
  },
  {
    id: 'tooltip',
    group: 'text',
    label: 'راهنمای واژه',
    hint: ':tooltip[واژه]{text="…"}',
    action: {
      type: 'dialog',
      fields: [
        { name: 'text', label: 'واژه', type: 'text', required: true },
        { name: 'hint', label: 'معنی یا توضیح', type: 'text', required: true },
      ],
      build: (v) => `:tooltip[${v.text.trim()}]${attributes({ text: v.hint })}`,
    },
  },

  // ── headings
  { id: 'h2', group: 'heading', label: 'عنوان ۲ (##)', action: { type: 'prefix', prefix: () => '## ' } },
  { id: 'h3', group: 'heading', label: 'عنوان ۳ (###)', action: { type: 'prefix', prefix: () => '### ' } },
  { id: 'h4', group: 'heading', label: 'عنوان ۴ (####)', action: { type: 'prefix', prefix: () => '#### ' } },

  // ── blocks
  { id: 'bullets', group: 'block', label: 'فهرست', hint: '- مورد', action: { type: 'prefix', prefix: () => '- ' } },
  { id: 'numbers', group: 'block', label: 'فهرست شماره‌دار', hint: '1. مورد', action: { type: 'prefix', prefix: (index) => `${index + 1}. ` } },
  { id: 'quote', group: 'block', label: 'نقل‌قول', hint: '> متن', action: { type: 'prefix', prefix: () => '> ' } },
  { id: 'quote-long', group: 'block', label: 'نقل‌قول بازشونده', hint: '>$ متن بلند', action: { type: 'prefix', prefix: () => '>$ ' } },
  { id: 'quote-multi', group: 'block', label: 'نقل‌قول چندخطی', hint: '>> … <<', action: { type: 'wrap', before: '>> ', after: '<<', placeholder: 'متن نقل‌قول' } },
  { id: 'divider', group: 'block', label: 'خط جداکننده', hint: '---', action: { type: 'snippet', text: '\n---\n' } },
  {
    id: 'divider-text',
    group: 'block',
    label: 'خط با متن',
    hint: '--- متن ---',
    action: { type: 'dialog', fields: [{ name: 'text', label: 'متن وسط خط', type: 'text', required: true }], build: (v) => `\n--- ${v.text.trim()} ---\n` },
  },
  {
    id: 'code-block',
    group: 'block',
    label: 'بلوک کد',
    hint: '``` ```',
    action: {
      type: 'dialog',
      fields: [
        { name: 'lang', label: 'زبان (اختیاری)', type: 'text', placeholder: 'js' },
        { name: 'text', label: 'کد', type: 'textarea', required: true },
      ],
      build: (v) => `\n\`\`\`${v.lang.trim()}\n${v.text.replace(/\n+$/, '')}\n\`\`\`\n`,
    },
  },
  {
    id: 'table',
    group: 'block',
    label: 'جدول',
    hint: '| الف | ب |',
    action: {
      type: 'dialog',
      fields: [
        { name: 'columns', label: 'تعداد ستون', type: 'number', initial: '3', required: true },
        { name: 'rows', label: 'تعداد ردیف', type: 'number', initial: '2', required: true },
      ],
      build: (v) => {
        const columns = Math.min(8, Math.max(1, Number(v.columns) || 1))
        const rows = Math.min(30, Math.max(1, Number(v.rows) || 1))
        const row = (cell: (index: number) => string) => `| ${Array.from({ length: columns }, (_, index) => cell(index)).join(' | ')} |`
        return ['', row((index) => `ستون ${index + 1}`), row(() => '---'), ...Array.from({ length: rows }, () => row(() => ' ')), ''].join('\n')
      },
    },
  },

  // ── links
  {
    id: 'link',
    group: 'link',
    label: 'لینک',
    hint: '[متن](آدرس)',
    action: {
      type: 'dialog',
      fields: [
        { name: 'text', label: 'متن لینک', type: 'text', required: true },
        { name: 'kind', label: 'به کجا؟', type: 'select', options: options(['url', 'آدرس اینترنتی (https://…)'], ['article', 'یک مقالهٔ همین سایت']) },
        { name: 'url', label: 'آدرس', type: 'text', placeholder: 'https://…' },
        { name: 'article', label: 'مقاله', type: 'article' },
        { name: 'heading', label: 'عنوان داخل مقاله (اختیاری)', type: 'text', hint: 'متن عنوان `##` یا `###` که لینک تا آن برود' },
      ],
      build: (v) => `[${v.text.trim()}](${linkTo(v.kind, v.url, v.article, v.heading)})`,
    },
  },
  {
    id: 'video-time',
    group: 'link',
    label: 'لینک به دقیقهٔ ویدیو',
    hint: '[متن](#t=2:30)',
    action: {
      type: 'dialog',
      fields: [
        { name: 'text', label: 'متن لینک', type: 'text', required: true },
        { name: 'time', label: 'زمان', type: 'text', required: true, placeholder: '2:30', hint: 'ثانیه (90)، 1m30s یا 2:30' },
        { name: 'video', label: 'شمارهٔ ویدیو در مقاله', type: 'number', initial: '1' },
        { name: 'article', label: 'مقالهٔ دیگر (اختیاری)', type: 'article', hint: 'خالی = همین مقاله' },
      ],
      build: (v) => {
        const hash = videoLinkHash(0, Number(v.video) || 1).replace('#t=0', `#t=${v.time.trim()}`)
        return `[${v.text.trim()}](${v.article}${hash})`
      },
    },
  },

  // ── media
  {
    id: 'image',
    group: 'media',
    label: 'عکس',
    hint: '![توضیح](آدرس)',
    action: {
      type: 'dialog',
      fields: [
        { name: 'src', label: 'عکس (آدرس یا فایل)', type: 'media', required: true, accept: 'image/*' },
        { name: 'alt', label: 'متن جایگزین (alt)', type: 'text', hint: 'در کپی تلگرام به‌جای «عکس» نوشته می‌شود و به عکس لینک می‌شود' },
      ],
      build: (v) => `![${v.alt.trim()}](${v.src.trim()})`,
    },
  },
  {
    id: 'video',
    group: 'media',
    label: 'ویدیو',
    hint: '::video{link=…}',
    action: {
      type: 'dialog',
      fields: [
        { name: 'link', label: 'ویدیو (آدرس یا فایل)', type: 'media', required: true, accept: 'video/*' },
        { name: 'cover', label: 'عکس پوستر (اختیاری)', type: 'media', accept: 'image/*' },
        { name: 'alt', label: 'متن جایگزین (alt)', type: 'text' },
      ],
      build: (v) => `\n::video${attributes({ link: v.link, cover: v.cover, alt: v.alt })}\n`,
    },
  },
  {
    id: 'audio',
    group: 'media',
    label: 'صدا',
    hint: '::audio{link=…}',
    action: {
      type: 'dialog',
      fields: [
        { name: 'link', label: 'صدا (آدرس یا فایل)', type: 'media', required: true, accept: 'audio/*' },
        { name: 'alt', label: 'متن جایگزین (alt)', type: 'text' },
      ],
      build: (v) => `\n::audio${attributes({ link: v.link, alt: v.alt })}\n`,
    },
  },
  {
    id: 'gallery',
    group: 'media',
    label: 'گالری',
    hint: ':::gallery',
    action: {
      type: 'dialog',
      fields: [{ name: 'items', label: 'عکس‌ها، گیف‌ها و ویدیوها (آدرس یا فایل)', type: 'medias', required: true, accept: 'image/*,video/*' }],
      build: (v) => `\n:::gallery\n${lines(v.items).map((item) => `![](${item})`).join('\n')}\n:::\n`,
    },
  },

  // ── embeds
  {
    id: 'youtube',
    group: 'embed',
    label: 'یوتیوب',
    hint: '::youtube{url=…}',
    action: {
      type: 'dialog',
      fields: [
        { name: 'url', label: 'آدرس ویدیو', type: 'text', required: true, placeholder: 'https://youtu.be/…' },
        { name: 'start', label: 'شروع از (اختیاری)', type: 'text', placeholder: '1m30s' },
        { name: 'title', label: 'عنوان', type: 'text' },
        { name: 'caption', label: 'توضیح زیر ویدیو', type: 'text' },
      ],
      build: (v) => `\n::youtube${attributes({ url: v.url, start: v.start, title: v.title, caption: v.caption })}\n`,
    },
  },
  {
    id: 'instagram',
    group: 'embed',
    label: 'اینستاگرام',
    hint: '::instagram{url=…}',
    action: {
      type: 'dialog',
      fields: [
        { name: 'url', label: 'آدرس پست / ریلز', type: 'text', required: true, placeholder: 'https://www.instagram.com/p/…' },
        { name: 'caption', label: 'توضیح', type: 'text' },
      ],
      build: (v) => `\n::instagram${attributes({ url: v.url, caption: v.caption })}\n`,
    },
  },
  {
    id: 'aparat',
    group: 'embed',
    label: 'آپارات',
    hint: '::aparat{id=…}',
    action: {
      type: 'dialog',
      fields: [
        { name: 'id', label: 'شناسهٔ ویدیو', type: 'text', required: true },
        { name: 'title', label: 'عنوان', type: 'text' },
      ],
      build: (v) => `\n::aparat${attributes({ id: v.id, title: v.title })}\n`,
    },
  },
  {
    id: 'embed',
    group: 'embed',
    label: 'صفحهٔ بیرونی',
    hint: '::embed{src=…}',
    action: {
      type: 'dialog',
      fields: [
        { name: 'src', label: 'آدرس صفحه (https)', type: 'text', required: true },
        { name: 'height', label: 'ارتفاع (اختیاری)', type: 'text', placeholder: '500' },
        { name: 'title', label: 'عنوان', type: 'text' },
        { name: 'caption', label: 'توضیح', type: 'text' },
      ],
      build: (v) => `\n::embed${attributes({ src: v.src, height: v.height, title: v.title, caption: v.caption })}\n`,
    },
  },
  {
    id: 'source',
    group: 'embed',
    label: 'کارت منبع',
    hint: ':::source{…}',
    action: {
      type: 'dialog',
      fields: [
        { name: 'text', label: 'متن نقل‌قول', type: 'textarea', required: true },
        { name: 'site', label: 'نام سایت یا کتاب', type: 'text' },
        { name: 'title', label: 'عنوان', type: 'text' },
        { name: 'ref', label: 'مرجع (کتاب، جلد، صفحه …)', type: 'text' },
        { name: 'grade', label: 'درجهٔ حدیث', type: 'select', options: options(['', 'نامشخص'], ['sahih', 'صحیح'], ['hasan', 'حسن'], ['daif', 'ضعیف'], ['mawdu', 'موضوع']) },
        { name: 'url', label: 'آدرس منبع', type: 'text', placeholder: 'https://…' },
        { name: 'arabic', label: 'متن عربی است', type: 'checkbox' },
      ],
      build: (v) =>
        `\n:::source${attributes({ site: v.site, title: v.title, ref: v.ref, grade: v.grade, url: v.url, lang: yesNo(v.arabic) ? 'ar' : '', dir: yesNo(v.arabic) ? 'rtl' : '' })}\n${v.text.trim()}\n:::\n`,
    },
  },

  // ── structure
  {
    id: 'accordion',
    group: 'structure',
    label: 'آکاردئون',
    hint: ':::accordion',
    action: {
      type: 'dialog',
      fields: [
        { name: 'title', label: 'عنوان', type: 'text', required: true },
        { name: 'text', label: 'متن داخل آن', type: 'textarea', required: true },
        { name: 'open', label: 'باز باشد', type: 'checkbox' },
      ],
      build: (v) => `\n:::accordion\n:::item${attributes({ title: v.title, open: yesNo(v.open) })}\n${v.text.trim()}\n:::\n:::\n`,
    },
  },
  {
    id: 'chat',
    group: 'structure',
    label: 'چت (گفت‌وگو)',
    hint: '::chat',
    action: {
      type: 'dialog',
      fields: [
        { name: 'a', label: 'نام طرف اول (اختیاری)', type: 'text' },
        { name: 'b', label: 'نام طرف دوم (اختیاری)', type: 'text' },
        { name: 'messages', label: 'پیام‌ها (هر خط یک پیام؛ اگر با «الف:» یا «ب:» شروع نشود، نوبتی می‌شود)', type: 'textarea', required: true },
      ],
      build: (v) => {
        let side: 'a' | 'b' = 'b'
        const messages = lines(v.messages).map((line) => {
          const explicit = line.match(/^(a|b|الف|ب)\s*[:：]\s*(.*)$/i)
          if (explicit) side = /^(a|الف)$/i.test(explicit[1]) ? 'a' : 'b'
          else side = side === 'a' ? 'b' : 'a'
          return `${side}(${(explicit ? explicit[2] : line).replace(/\n/g, ' ')})`
        })
        return `\n::chat${attributes({ a: v.a, b: v.b })}\n${messages.join('\n')}\n::\n`
      },
    },
  },
  {
    id: 'alert',
    group: 'structure',
    label: 'اعلان',
    hint: ':::alert',
    action: {
      type: 'dialog',
      fields: [
        { name: 'type', label: 'نوع', type: 'select', options: options(['info', 'اطلاع'], ['success', 'موفق'], ['warning', 'هشدار'], ['danger', 'خطر']) },
        { name: 'text', label: 'متن', type: 'textarea', required: true },
      ],
      build: (v) => `\n:::alert${attributes({ type: v.type })}\n${v.text.trim()}\n:::\n`,
    },
  },
  {
    id: 'card',
    group: 'structure',
    label: 'کارت',
    hint: ':::card',
    action: {
      type: 'dialog',
      fields: [
        { name: 'title', label: 'عنوان', type: 'text', required: true },
        { name: 'image', label: 'عکس (اختیاری)', type: 'media', accept: 'image/*' },
        { name: 'text', label: 'متن', type: 'textarea', required: true },
      ],
      build: (v) => `\n:::card${attributes({ title: v.title, image: v.image })}\n${v.text.trim()}\n:::\n`,
    },
  },
  {
    id: 'collapse',
    group: 'structure',
    label: 'جمع‌شونده',
    hint: ':::collapse',
    action: {
      type: 'dialog',
      fields: [
        { name: 'title', label: 'عنوان', type: 'text', required: true },
        { name: 'text', label: 'متن', type: 'textarea', required: true },
      ],
      build: (v) => `\n:::collapse${attributes({ title: v.title })}\n${v.text.trim()}\n:::\n`,
    },
  },
  {
    id: 'lead',
    group: 'structure',
    label: 'مقدمهٔ برجسته',
    hint: ':::lead',
    action: { type: 'wrap', before: '\n:::lead\n', after: '\n:::\n', placeholder: 'مقدمه' },
  },
  {
    id: 'modal',
    group: 'structure',
    label: 'پنجرهٔ بازشو',
    hint: ':::modal',
    action: {
      type: 'dialog',
      fields: [
        { name: 'trigger', label: 'متن دکمه', type: 'text', required: true },
        { name: 'title', label: 'عنوان پنجره', type: 'text', required: true },
        { name: 'text', label: 'متن داخل پنجره', type: 'textarea', required: true },
      ],
      build: (v) => `\n:::modal${attributes({ trigger: v.trigger, title: v.title })}\n${v.text.trim()}\n:::\n`,
    },
  },
]

/** The stickers of `src/emojis/emojis.ts`, one entry per distinct emoji. */
export const STICKERS: readonly string[] = Object.keys(emojis)

export const elementById = (id: string): EditorElement | undefined => EDITOR_ELEMENTS.find((element) => element.id === id)

/** Returns the word around a character index. Used so a double-click wraps only the clicked word, not trailing space. */
export function wordRangeAt(value: string, index: number): [number, number] {
  if (!value) return [0, 0]
  const position = Math.max(0, Math.min(value.length, index))
  if (position < value.length && /\s/.test(value[position])) return [position, position]
  let start = position
  let end = position
  while (start > 0 && !/[\s()[\]{}.,!?،؛:«»"'*_~|<>/\\]/u.test(value[start - 1])) start -= 1
  while (end < value.length && !/[\s()[\]{}.,!?،؛:«»"'*_~|<>/\\]/u.test(value[end])) end += 1
  return [start, end]
}

// ───────────────────────────── applying an element to the text of the editor

export interface Edit {
  value: string
  /** The selection after the edit. */
  start: number
  end: number
}

/** Excludes selection-edge spaces while keeping their source characters outside the edit. */
export function trimSelection(value: string, start: number, end: number): [number, number] {
  let trimmedStart = Math.max(0, Math.min(value.length, Math.min(start, end)))
  let trimmedEnd = Math.max(trimmedStart, Math.min(value.length, Math.max(start, end)))
  const isSelectionWhitespace = (character: string): boolean => /[ \t\r\n\u00a0]/.test(character)
  while (trimmedStart < trimmedEnd && isSelectionWhitespace(value[trimmedStart])) trimmedStart += 1
  while (trimmedEnd > trimmedStart && isSelectionWhitespace(value[trimmedEnd - 1])) trimmedEnd -= 1
  return [trimmedStart, trimmedEnd]
}

export function wrapSelection(
  value: string,
  start: number,
  end: number,
  before: string,
  after: string,
  placeholder = '',
): Edit {
  const [trimmedStart, trimmedEnd] = trimSelection(value, start, end)
  const selected = value.slice(trimmedStart, trimmedEnd) || placeholder
  const text = `${before}${selected}${after}`
  return replaceRange(value, trimmedStart, trimmedEnd, text, [before.length, before.length + selected.length])
}

export function quoteSelection(value: string, start: number, end: number): Edit {
  const [trimmedStart, trimmedEnd] = trimSelection(value, start, end)
  if (trimmedStart === trimmedEnd) return { value, start: trimmedStart, end: trimmedEnd }
  const lineStart = value.lastIndexOf('\n', trimmedStart - 1) + 1
  const nextNewline = value.indexOf('\n', trimmedEnd)
  const lineEnd = nextNewline < 0 ? value.length : nextNewline
  const selectedLines = value.slice(lineStart, lineEnd).split('\n')
  const quoted = selectedLines.map((line) => `> ${line}`).join('\n')
  return replaceRange(value, lineStart, lineEnd, quoted, [trimmedStart - lineStart + 2, trimmedEnd - lineStart + (selectedLines.length * 2)])
}

export function buildLink(text: string, url: string): string {
  return `[${text}](${url.trim().replace(/[()]/g, (character) => encodeURIComponent(character))})`
}

export function isValidEditorLinkTarget(value: string): boolean {
  const target = value.trim()
  return /^(?:https?:\/\/|mailto:|tg:)/i.test(target) || (/^\/(?!\/)/.test(target) && !/[\s\\]/.test(target))
}

export function buildTooltip(text: string, hint: string): string {
  return `:tooltip[${text.trim()}]${attributes({ text: hint })}`
}

export type SpoilerMode = 'default' | 'custom' | 'none'

export function buildSpoiler(text: string, mode: SpoilerMode, animationText = ''): string {
  const content = text.trim()
  if (mode === 'default') return `||${content}||`
  return `||${content}||{متن انیمیشن:${mode === 'custom' ? animationText.trim() : ''}}`
}

/** Writes `text` over the selection `[start, end)`; `select` tells what to select afterwards (relative to the new text). */
export function replaceRange(value: string, start: number, end: number, text: string, select?: [number, number]): Edit {
  const next = value.slice(0, start) + text + value.slice(end)
  return { value: next, start: start + (select ? select[0] : text.length), end: start + (select ? select[1] : text.length) }
}

/** `wrap`, `prefix` and `snippet` need no form: this applies them. (`dialog` elements are applied with their built text.) */
export function applyAction(action: Exclude<ElementAction, { type: 'dialog' }>, value: string, start: number, end: number): Edit {
  if (action.type === 'wrap') {
    return wrapSelection(value, start, end, action.before, action.after, action.placeholder)
  }
  if (action.type === 'snippet') return replaceRange(value, start, end, action.text)
  // prefix: whole lines that the selection touches
  const lineStart = value.lastIndexOf('\n', start - 1) + 1
  const lineEndIndex = value.indexOf('\n', end)
  const lineEnd = lineEndIndex < 0 ? value.length : lineEndIndex
  const block = value
    .slice(lineStart, lineEnd)
    .split('\n')
    .map((line, index) => `${action.prefix(index)}${line}`)
    .join('\n')
  return replaceRange(value, lineStart, lineEnd, block)
}
