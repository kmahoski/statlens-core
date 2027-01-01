import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'
import { csv, markdown, pdf, type Report, type Table } from './exports'

const table: Table = {
  headers: ['Métrique', 'Value', 'Unavailable reason'],
  rows: [
    ['"Q",\nmean', 1.2345678901234567, ''],
    ['Sample SD', null, 'Requires ≥ 2 observations'],
  ],
}
const report: Report = {
  title: 'Café operations',
  author: 'Ada',
  organization: 'Research',
  paper: 'A4',
  blocks: [
    { title: 'Summary', table },
    { title: 'Methods', paragraphs: ['Type 7 quantiles', 'Sample variance requires n ≥ 2.'] },
  ],
}
afterEach(() => vi.unstubAllGlobals())

it('writes lossless UTF-8 CSV, multiline labels, separate reasons and exact numeric values', async () => {
  const data = csv(table, false)
  expect(data.type).toBe('text/csv;charset=utf-8')
  expect(await data.text()).toBe(
    '"Métrique","Value","Unavailable reason"\r\n"""Q"",\nmean",1.2345678901234567,""\r\n"Sample SD",,"Requires ≥ 2 observations"\r\n',
  )
  const raw = await csv(
    { headers: ['Number'], rows: [[-0], [Number.MIN_VALUE], [Number.MAX_VALUE]] },
    true,
  ).text()
  expect(raw).toBe('"Number"\r\n-0\r\n5e-324\r\n1.7976931348623157e+308\r\n')
  expect(() => csv({ headers: ['x'], rows: [[Infinity]] }, false)).toThrow()
})

it('escapes spreadsheet operators only in safe mode and leaves real negative numbers numeric', async () => {
  const entries: Table = {
    headers: ['=FORMULA', 'Value'],
    rows: [
      ['  @cmd', -1],
      ['-1', 10],
      ['\t+cmd', 20],
      ['\u200b＝cmd', 30],
    ],
  }
  expect(await csv(entries, true).text()).toBe(
    '"\'=FORMULA","Value"\r\n"\'  @cmd",-1\r\n"\'-1",10\r\n"\'\t+cmd",20\r\n"\'\u200b＝cmd",30\r\n',
  )
  expect(await csv(entries, false).text()).toContain('"  @cmd",-1')
  expect(entries.rows[1][0]).toBe('-1')
})

it('packages literal Markdown, preserving order and escaping embedded markup and table separators', async () => {
  const notes = {
    title: 'Notes\n## inject',
    paragraphs: ['<script>bad</script> ![x](https://example.org) & \n# Title'],
  }
  const blob = await markdown({
    ...report,
    blocks: [
      notes,
      ...report.blocks,
      {
        title: 'Frequencies',
        table: { headers: ['Group', 'Count'], rows: [['A|B', 4]] },
      },
    ],
  })
  expect(blob.type).toBe('application/zip')
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
  expect(Object.keys(files)).toEqual(['report.md'])
  const text = strFromU8(files['report.md'])
  expect(text).toContain('# Café operations\n\nAda · Research')
  expect(text).toContain('## Notes<br>\\#\\# inject')
  expect(text).toContain('&lt;script&gt;bad&lt;/script&gt;')
  expect(text).not.toContain('![x]')
  expect(text).not.toContain('https://')
  expect(text).toContain('| A\\|B | 4 |')
  expect(text).toContain('| --- | ---: |')
  expect(text).toContain('| "Q",<br>mean | 1.2345678901234567 |  |')
  expect(text.indexOf('## Summary')).toBeLessThan(text.indexOf('## Methods'))
})

// Read the embedded character mappings and text operators in our jsPDF output.
// This exercises the real PDF without a system dependency on a PDF reader.
function pageText(raw: string) {
  const streams = Array.from(raw.matchAll(/\nstream\n([\s\S]*?)\nendstream/g), (m) =>
    inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1'),
  )
  const glyphs = new Map<string, string>()
  for (const stream of streams.filter((s) => s.includes('beginbfchar'))) {
    for (const [, glyph, point] of stream.matchAll(/<([a-f0-9]{4})><([a-f0-9]{4})>/gi)) {
      glyphs.set(glyph, String.fromCharCode(parseInt(point, 16)))
    }
  }
  return streams
    .filter((s) => s.includes(' Tj'))
    .map((s) =>
      Array.from(s.matchAll(/<([a-f0-9]+)> Tj/gi), ([, text]) =>
        text.replace(/.{4}/g, (id) => glyphs.get(id) ?? '?'),
      ).join('\n'),
    )
}

it.each(['A4', 'Letter'] as const)(
  'paginates a dense %s PDF, repeating headings without losing labels',
  async (paper) => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (!/^\/fonts\/DejaVuSans(-Bold)?\.ttf$/.test(url)) throw new Error('Unexpected font request')
      return new Response(new Uint8Array(readFileSync('public' + url)))
    })
    const rows = Array.from({ length: 82 }, (_, i) => ['Group ' + i, i, ''])
    rows[1][0] = 'Long label '.repeat(50) + 'END'
    const blob = await pdf({
      ...report,
      paper,
      blocks: [{ title: 'Summary', table: { ...table, rows } }, report.blocks[1]],
    })
    expect(blob.type).toBe('application/pdf')
    const raw = Buffer.from(await blob.arrayBuffer()).toString('latin1')
    expect(raw).toContain(paper === 'A4' ? '/MediaBox [0 0 595.28 841.89]' : '/MediaBox [0 0 612. 792.]')
    expect(raw).toContain('/FontFile2')
    const pages = pageText(raw)
    expect(pages.length).toBeGreaterThanOrEqual(3)
    pages.forEach((text, i) => {
      expect(text).toContain(`Page ${i + 1} of ${pages.length}`)
      if (text.includes('Group ')) expect(text).toContain('Métrique')
    })
    const text = pages.join('\n')
    expect(text).toContain('Café operations')
    expect(text).toContain('END')
    expect(text.match(/Long\s+label/g)).toHaveLength(50)
    expect(text).toContain('Group 81')
    expect(text).toContain('Sample variance requires n ≥ 2.')
  },
)
