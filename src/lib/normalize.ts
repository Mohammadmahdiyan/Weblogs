const digitMap = new Map<string, string>([
  ...Array.from({ length: 10 }, (_unused, digit) => [String.fromCharCode(0x0660 + digit), String(digit)] as const),
  ...Array.from({ length: 10 }, (_unused, digit) => [String.fromCharCode(0x06f0 + digit), String(digit)] as const),
])

/**
 * Marks that are never typed when searching: Arabic honorific signs (ؐ…), harakat and tanwin (َ ً ِ ُ ّ ْ …), the
 * dagger alef (ٰ), tatweel (ـ), and the Quranic annotation marks of the Uthmani script (ۡ ۚ ۖ ۦ ۜ …, also the
 * extended ones ࣰ ࣱ).
 */
// eslint-disable-next-line no-misleading-character-class
const MARKS = /[\u0610-\u061a\u064b-\u065f\u0670\u0640\u06d6-\u06ed\u08d3-\u08ff]/g

/**
 * One letter-by-letter folding used by every search (title, content, in-page highlight), so a phrase typed without
 * marks finds the fully vowelled text:
 *  - marks above are removed: «يضرب مثلا ما» finds «يَضْرِبَ مَثَلًا مَا» (also in the Quranic script)
 *  - alef forms آ أ إ ٱ → ا  («ان الله» finds «إِنَّ ٱللَّهَ»), ؤ → و, ئ → ی, ة → ه
 *  - Arabic ي ى ك → Persian ی ک, digits → ASCII, zero-width characters removed, Latin lowercased
 */
function foldText(value: string): string {
  return value
    .normalize('NFKC')
    .replace(MARKS, '')
    .replace(/[آأإٱ]/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ی')
    .replace(/ة/g, 'ه')
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u200b-\u200f\ufeff]/g, '')
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => digitMap.get(digit) ?? digit)
    .toLowerCase()
}

export function normalizeSearchText(value: string): string {
  return foldText(value).trim().replace(/\s+/g, ' ')
}

export interface NormalizedText {
  /** Same text `normalizeSearchText` produces. */
  text: string
  /** `map[i]` = index in the ORIGINAL string of the character that produced `text[i]`. */
  map: number[]
}

const foldCharacter = foldText

/**
 * Like `normalizeSearchText`, but also remembers where every normalized character came from.
 * Normalizing changes the length of a text (ZWNJ, diacritics and repeated spaces disappear), so an index
 * found in the normalized text must be mapped back before it is used on the original text.
 */
export function normalizeWithMap(value: string): NormalizedText {
  let text = ''
  const map: number[] = []
  let spaceAt = -1
  let position = 0

  for (const character of value) {
    const start = position
    position += character.length
    for (const folded of foldCharacter(character)) {
      if (/\s/u.test(folded)) {
        if (text && spaceAt < 0) spaceAt = start
        continue
      }
      if (spaceAt >= 0) {
        text += ' '
        map.push(spaceAt)
        spaceAt = -1
      }
      text += folded
      // One entry per UTF-16 unit, so indexes into `text` and `map` always agree (emoji take two units).
      for (let unit = 0; unit < folded.length; unit++) map.push(start)
    }
  }
  return { text, map }
}
