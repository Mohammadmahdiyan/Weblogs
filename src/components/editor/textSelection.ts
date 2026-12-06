import { trimSelection, wordRangeAt } from '../../lib/editorElements'

export function normalizeDoubleClickSelection(target: EventTarget | null): void {
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return
  if (target instanceof HTMLInputElement && !['text', 'search', 'url', 'tel', 'password'].includes(target.type)) return
  const selectionStart = target.selectionStart
  const selectionEnd = target.selectionEnd
  if (selectionStart === null || selectionEnd === null) return

  let [start, end] = trimSelection(target.value, selectionStart, selectionEnd)
  if (selectionStart === selectionEnd) {
    let position = selectionStart
    if (position > 0 && (position === target.value.length || /[ \t\r\n\u00a0]/.test(target.value[position] ?? ''))) position -= 1
    ;[start, end] = wordRangeAt(target.value, position)
  }
  target.setSelectionRange(start, end)
}
