import { describe, expect, it } from 'vitest'
import { decideSubmit, findExactMatches, parseSearchQuery, parseWordsQuery, toContentSearchQuery, toWordsSearchQuery } from '../src/lib/search.ts'

const articles = [
  { slug: 'married-prophet-with-ayesha', title: 'ازدواج پیامبر ص با مادر عایشه رض', suggestions: ['دلیل ازدواج پیامبر ص با مادر عایشه رض', 'ازدواج پیامبر ص با دختر 6 ساله'] },
  { slug: 'other', title: 'مقاله دیگر', suggestions: ['سوال دیگر'] },
]

describe('exact suggestion → navigate', () => {
  it('matches a suggestion regardless of Persian digits and letter variants', () => {
    expect(findExactMatches(articles, 'ازدواج پیامبر ص با دختر ۶ ساله').map((a) => a.slug)).toEqual(['married-prophet-with-ayesha'])
  })

  it('navigates when exactly one article matches', () => {
    expect(decideSubmit(articles, 'مقاله دیگر', [])).toEqual({ action: 'navigate', slug: 'other' })
  })

  it('shows the list for fuzzy queries without a strong single match', () => {
    expect(decideSubmit(articles, 'ازدواج', [{ slug: 'a', score: 0.3 }])).toEqual({ action: 'list' })
  })

  it('shows the list when more than one article matches exactly', () => {
    const duplicate = [...articles, { slug: 'copy', title: 'مقاله دیگر', suggestions: [] }]
    expect(decideSubmit(duplicate, 'مقاله دیگر', [])).toEqual({ action: 'list' })
  })
})

describe('content search offer', () => {
  it('turns a query that found nothing into a content-search query', () => {
    expect(toContentSearchQuery('بشر بن سلیمان بصری')).toBe('محتوا::بشر بن سلیمان بصری')
    expect(toContentSearchQuery('  بشر بن سلیمان  ')).toBe('محتوا::بشر بن سلیمان')
  })

  it('never offers content search twice', () => {
    expect(toContentSearchQuery('محتوا::بشر بن سلیمان بصری')).toBeNull()
    expect(toContentSearchQuery(' محتوا :: بشر')).toBeNull()
  })

  it('has nothing to offer for an empty query', () => {
    expect(toContentSearchQuery('   ')).toBeNull()
  })

  it('parses the mode and the term', () => {
    expect(parseSearchQuery('محتوا::  بشر ')).toEqual({ contentSearch: true, term: 'بشر' })
    expect(parseSearchQuery('بشر')).toEqual({ contentSearch: false, term: 'بشر' })
  })
})

describe('word by word search', () => {
  it('parses the prefix', () => {
    expect(parseWordsQuery('کلمات::بشر سلیمان')).toEqual({ wordSearch: true, term: 'بشر سلیمان' })
    expect(parseWordsQuery(' کلمات :: x ')).toEqual({ wordSearch: true, term: 'x' })
    expect(parseWordsQuery('بشر سلیمان')).toEqual({ wordSearch: false, term: 'بشر سلیمان' })
  })

  it('is offered for two words or more, once, and not after another search mode', () => {
    expect(toWordsSearchQuery('بشر بن سلیمان')).toBe('کلمات::بشر بن سلیمان')
    expect(toWordsSearchQuery('بشر')).toBeNull()
    expect(toWordsSearchQuery('  ')).toBeNull()
    expect(toWordsSearchQuery('کلمات::بشر سلیمان')).toBeNull()
    expect(toWordsSearchQuery('محتوا::بشر سلیمان')).toBeNull()
  })

  it('does not make the content-search offer for a word search', () => {
    expect(toContentSearchQuery('کلمات::بشر سلیمان')).toBeNull()
    expect(toContentSearchQuery('بشر سلیمان')).toBe('محتوا::بشر سلیمان')
  })
})
