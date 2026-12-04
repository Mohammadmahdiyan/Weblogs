import { describe, expect, it } from 'vitest'
import { crc32, createZip } from '../src/lib/zip.ts'

const text = (value: string) => new TextEncoder().encode(value)

describe('crc32', () => {
  it('matches the standard check value', () => {
    expect(crc32(text('123456789'))).toBe(0xcbf43926)
  })
})

describe('createZip', () => {
  it('writes the signatures, the UTF-8 names and the stored data, and ends with the central directory', () => {
    const zip = createZip([{ path: 'content/a/عکس.txt', data: text('سلام') }], new Date(2026, 10, 27, 10, 30, 12))
    const view = new DataView(zip.buffer)
    expect(view.getUint32(0, true)).toBe(0x04034b50)
    expect(view.getUint16(6, true) & 0x0800).toBe(0x0800)
    expect(view.getUint32(zip.length - 22, true)).toBe(0x06054b50)
    expect(view.getUint16(zip.length - 22 + 10, true)).toBe(1)
    expect(new TextDecoder().decode(zip)).toContain('content/a/عکس.txt')
    expect(new TextDecoder().decode(zip)).toContain('سلام')
  })

  it('counts every entry in the end record, also an empty file', () => {
    const zip = createZip([
      { path: 'a.txt', data: text('x') },
      { path: 'b.txt', data: new Uint8Array() },
    ])
    expect(new DataView(zip.buffer).getUint16(zip.length - 22 + 10, true)).toBe(2)
  })
})
