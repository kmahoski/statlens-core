import { strToU8, zipSync } from 'fflate'
import { alignRight } from './exportTable'
import { parseChart } from './exportSvg'

export { chartPNG } from './exportSvg'
export { chartPDF, pdf } from './exportPdf'

export type Table = {
  headers: string[]
  rows: (string | number | null)[][]
  caption?: string
}

export type Block = {
  title: string
  paragraphs?: string[]
  table?: Table
  svg?: string
  caption?: string
}

export type Report = {
  title: string
  author: string
  organization: string
  paper: 'A4' | 'Letter'
  blocks: Block[]
}

// Numeric values are serialized independently of the display locale and precision.
// Null leaves the value field empty. The caller supplies the separate reason column.
export function csv(table: Table, safe: boolean): Blob {
  function field(value: string | number | null) {
    if (value === null) return ''
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new Error('A CSV value is outside the numeric range.')
      return Object.is(value, -0) ? '-0' : String(value)
    }
    // Also guard against leading whitespace, invisible formatting and fullwidth operators.
    const unsafe = /^[\t\r\n]|^[\s\p{Cc}\p{Cf}]*[=+@\-＝＋＠－]/u.test(value)
    const prefix = safe && unsafe ? "'" : ''
    return '"' + prefix + value.replaceAll('"', '""') + '"'
  }
  const row = (cells: Table['rows'][number]) => cells.map(field).join(',') + '\r\n'
  return new Blob([row(table.headers), table.rows.map(row).join('')], { type: 'text/csv;charset=utf-8' })
}

// Keep generated markup separate from labels and notes. Newlines inside untrusted
// text must not turn into new Markdown block elements or table rows.
function literal(value: string | number | null) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/[\\`*_[\]{}()#+!|~$^-]/g, '\\$&')
    .replace(/(^|\s)(\d+)\.(?=\s)/g, '$1$2\\.')
    .replaceAll('://', '&#58;//')
    .replaceAll('@', '&#64;')
    .replace(/www\./gi, (s) => s.slice(0, 3) + '&#46;')
    .replace(/\r\n?|\n/g, '<br>')
}

export async function markdown(report: Report): Promise<Blob> {
  const files: Record<string, Uint8Array> = {}
  const sections = ['# ' + literal(report.title)]
  const byline = [report.author, report.organization].filter(Boolean).map(literal)
  if (byline.length) sections.push(byline.join(' · '))
  let figure = 0
  for (const block of report.blocks) {
    sections.push('## ' + literal(block.title))
    for (const text of block.paragraphs ?? []) sections.push(literal(text))
    if (block.table) {
      const { headers, rows, caption } = block.table
      const line = (cells: Table['rows'][number]) => '| ' + cells.map(literal).join(' | ') + ' |'
      const separator = '| ' + headers.map((h, i) => (alignRight(h, i) ? '---:' : '---')).join(' | ') + ' |'
      sections.push([line(headers), separator, ...rows.map(line)].join('\n'))
      if (caption) sections.push(literal(caption))
    }
    if (block.svg) {
      const file = 'charts/figure-' + ++figure + '.svg'
      files[file] = strToU8(parseChart(block.svg).xml)
      sections.push('![' + literal(block.title) + '](' + file + ')')
    }
    if (block.caption) sections.push(literal(block.caption))
  }
  files['report.md'] = strToU8(sections.join('\n\n') + '\n')
  const bytes = zipSync(files, { level: 6 })
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
}
