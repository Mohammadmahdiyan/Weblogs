import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { honorifics } from '../src/lib/honorifics.ts'

describe('honorific SVG assets', () => {
  it('maps «حفظه الله» to an existing non-empty SVG', async () => {
    const file = honorifics['حفظه الله']?.file
    expect(file).toBe('hfz.svg')
    const svg = await readFile(new URL(`../public/honorifics/${file}`, import.meta.url), 'utf8')
    expect(svg).toContain('<svg')
    expect(svg).toContain('<path')
  })
})
