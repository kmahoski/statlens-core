import { describe, expect, it } from 'vitest'
import { parse, cell, quality, type Settings } from './import'
import { example } from './samples'

const read = (text: string, options?: Partial<Settings>) => parse(new TextEncoder().encode(text), options)

describe('source integrity', () => {
  it('preserves quoted delimiters, newlines, escaped quotes, raw spaces and trailing fields', () => {
    const p = read('\uFEFFName,,Name,Name (2)\r\n"Ma, Mei","a\r\n""b""", 1 ,\r\nC,3,4,5\r\n')
    expect(p.rows).toEqual([
      ['Ma, Mei', 'a\r\n"b"', ' 1 ', ''],
      ['C', '3', '4', '5'],
    ])
    expect(p.columns.map((c) => c.original)).toEqual(['Name', '', 'Name', 'Name (2)'])
    expect(new Set(p.columns.map((c) => c.name)).size).toBe(4)
    expect(p.columns.map((c) => c.id)).toEqual(['c1', 'c2', 'c3', 'c4'])
    expect(p.warnings.join(' ')).toMatch(/Header 2/)
  })
  it('decodes UTF-16 BOM and catches invalid bytes', () => {
    const bytes = Buffer.from('\uFEFFName\tScore\nZoë\t8', 'utf16le')
    for (const buffer of [bytes, Buffer.from(bytes).swap16()])
      expect(parse(buffer).rows).toEqual([['Zoë', '8']])
    expect(() => parse(Uint8Array.of(0xc0))).toThrow(/decode/)
  })
  it('requires explicit width resolution and preserves every logical record', () => {
    const text = 'a,b\n"long\ncell",2\n1\n3,4,5'
    expect(() => read(text)).toThrow(/record 3 has 1/)
    expect(read(text, { pad: true }).rows).toEqual([
      ['long\ncell', '2', ''],
      ['1', '', ''],
      ['3', '4', '5'],
    ])
    expect(() => read('a,b\n"oops,2')).toThrow(/quot/i)
  })
  it('accepts scalar data and retains internal blank records', () => {
    const p = read('1\n2\n\nbad\n3\n')
    expect(p.settings.header).toBe(false)
    expect(p.columns[0].kind).toBe('numeric')
    expect(quality(p, p.columns[0], 0)).toMatchObject({ valid: 3, missing: 1, invalid: 1, blanks: [3] })
    expect(read('7').rows).toEqual([['7']])
    expect(() => read('')).toThrow(/empty/)
  })
})

describe('explicit value interpretation', () => {
  it('does not erase categories or trim raw data', () => {
    const p = read('Group\nNA\n NA \n""\nNaN\nnull')
    const col = p.columns[0]
    expect(p.rows.map((r) => cell(r[0], col, p.settings))).toEqual(['NA', ' NA ', null, 'NaN', 'null'])
    expect(cell(' NA ', { ...col, trim: true }, { ...p.settings, missing: ['NA'] })).toBeNull()
  })
  it('protects identifiers and rejects unsafe, overflowing and non-finite numbers', () => {
    const p = read('code,large,case ID\n0005,9007199254740993,101')
    expect(p.columns.map((c) => c.kind)).toEqual(['identifier', 'identifier', 'identifier'])
    for (const token of [
      'Infinity',
      'NaN',
      '-Infinity',
      '9007199254740993',
      '1e500',
      '-1e-500',
      '0x42',
      '12 bad',
    ]) {
      expect(cell(token, { ...p.columns[0], kind: 'numeric' }, p.settings)).toBeUndefined()
    }
  })
  it('makes date and decimal choices explicit', () => {
    const text = 'Price;Date\n1.234,50;03/04/2024\n0,12;29/02/2024'
    const p = read(text, { decimal: ',', grouping: '.', date: 'DMY', delimiter: ';' })
    expect(p.warnings.join(' ')).toMatch(/date order/)
    expect(cell(p.rows[0][0], p.columns[0], p.settings)).toBe(1234.5)
    expect(cell('12.34,5', p.columns[0], p.settings)).toBeUndefined()
    expect(cell('03/04/2024', p.columns[1], p.settings)).toBe('2024-04-03')
    expect(cell('29/02/2023', p.columns[1], p.settings)).toBeUndefined()
    expect(read('1,23\n4,56').warnings.join(' ')).toMatch(/decimal commas/)
  })
  it('replays the same import settings for all examples', () => {
    for (const n of [0, 1, 2]) {
      const data = example(n),
        p = parse(data)
      expect(parse(data, p.settings)).toEqual(p)
      expect(p.columns[0].kind).toBe('numeric')
      if (n === 2) expect(quality(p, p.columns[0], 0)).toMatchObject({ invalid: 3, missing: 5, valid: 112 })
    }
  })
})

it('keeps repeated categorical observations and warns about ambiguous text headers', () => {
  expect(read('red\nblue\nred').rows).toEqual([['red'], ['blue'], ['red']])
  expect(read('Name\nA\nB').warnings.join(' ')).toMatch(/first record/)
  expect(read('Name\nA\nB', { header: false }).rows).toHaveLength(3)
})

it('recognizes non-finite tokens as invalid numeric observations unless explicitly missing', () => {
  const p = read('Value\n1\nNaN\nInfinity\n2')
  expect(quality(p, p.columns[0], 0)).toMatchObject({ valid: 2, invalid: 2, missing: 0 })
  p.settings.missing = ['NaN']
  expect(quality(p, p.columns[0], 0)).toMatchObject({ valid: 2, invalid: 1, missing: 1 })
})
