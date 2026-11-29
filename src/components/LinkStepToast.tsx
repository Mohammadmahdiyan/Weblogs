import { useState } from 'react'
import { toast } from 'react-toastify'
import { copyToClipboard } from '../lib/clipboard'

/** The same id for every such notice, so a new selection replaces the old notice instead of piling up. */
export const LINK_STEP_TOAST_ID = 'telegram-link-step'

/**
 * Making linked words in Telegram takes two copies, because no website can put linked words on the clipboard for
 * Telegram (it drops the link of the clipboard's HTML): the words, then the address, which Telegram Desktop offers
 * (already selected) in its «Create link» box. The first copy has just been made; this notice walks through the rest.
 */
export function LinkStepToast({ url }: { url: string }) {
  const [copied, setCopied] = useState(false)

  async function copyLink() {
    try {
      await copyToClipboard({ html: '', text: url })
      setCopied(true)
    } catch (error) {
      console.error('Copying the link failed:', error)
      toast.error('کپی کردن لینک با شکست مواجه شد.')
    }
  }

  return (
    <div dir="rtl" className="text-sm leading-7">
      {copied ? (
        <>
          <strong>لینک کپی شد.</strong> حالا در تلگرام: متن را انتخاب کنید ← <kbd>Ctrl</kbd>+<kbd>K</kbd> ← <kbd>Enter</kbd>.
          <br />
          (گوشی: متن را انتخاب کنید ← منو ← پیوند / Link ← لینک را بچسبانید.)
        </>
      ) : (
        <>
          <strong>مرحلهٔ ۱ انجام شد:</strong> متن کپی شد؛ آن را در تلگرام بچسبانید. <strong>مرحلهٔ ۲:</strong> برگردید و «کپی لینک» را بزنید.
          <br />
          <button
            type="button"
            onClick={() => void copyLink()}
            className="mt-1 cursor-pointer rounded-[var(--radius-sm)] border border-current bg-transparent px-3 py-1 font-semibold"
          >
            کپی لینک
          </button>
        </>
      )}
    </div>
  )
}
