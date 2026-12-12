import { trimSelection, wordRangeAt } from '../../lib/editorElements.ts'

export function normalizeDoubleClickSelection(target: EventTarget | null): void {
  if (!(target instanceof Element) || !['INPUT', 'TEXTAREA'].includes(target.tagName)) return
  const control = target as HTMLInputElement | HTMLTextAreaElement
  if (control.tagName === 'INPUT' && !['text', 'search', 'url', 'tel', 'password'].includes((control as HTMLInputElement).type)) return
  const selectionStart = control.selectionStart
  const selectionEnd = control.selectionEnd
  if (selectionStart === null || selectionEnd === null) return

  let [start, end] = trimSelection(control.value, selectionStart, selectionEnd)
  if (selectionStart === selectionEnd) {
    let position = selectionStart
    if (position > 0 && (position === control.value.length || /[ \t\r\n\u00a0]/.test(control.value[position] ?? ''))) position -= 1
    ;[start, end] = wordRangeAt(control.value, position)
  }
  control.setSelectionRange(start, end)
}
