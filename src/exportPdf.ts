import { jsPDF } from 'jspdf'
import { svg2pdf } from 'svg2pdf.js'
import type { Report, Table } from './exports'
import { alignRight } from './exportTable'
import { parseChart, raster, type ParsedChart } from './exportSvg'

const family = 'dejavu'
const ink = '#192539'
const accent = '#165ecb'
const slate = '#485874'
const rule = '#d9dfeb'
const margin = 44
const top = 65
const bottom = 54

// Both font files are local application assets in the offline cache.
async function createPDF(format: string | number[], landscape = false) {
  const doc = new jsPDF({
    unit: 'pt',
    format,
    orientation: landscape ? 'landscape' : 'portrait',
    compress: true,
    putOnlyUsedFonts: true,
    floatPrecision: 5,
  })
  const names = ['DejaVuSans.ttf', 'DejaVuSans-Bold.ttf']
  const fonts = await Promise.all(
    names.map(async (name) => {
      const response = await fetch('/fonts/' + name)
      if (!response.ok) throw new Error('The local PDF fonts are unavailable. Reload StatLens Core and try again.')
      const bytes = new Uint8Array(await response.arrayBuffer())
      let binary = ''
      for (let i = 0; i < bytes.length; i += 16384) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 16384))
      }
      return btoa(binary)
    }),
  )
  names.forEach((name, i) => {
    doc.addFileToVFS(name, fonts[i])
    doc.addFont(name, family, i ? 'bold' : 'normal')
  })
  return doc.setFont(family, 'normal')
}

// jsPDF drops unsupported glyphs. Use the system fallback for those lines only.
function needsFallback(doc: jsPDF, value: string) {
  const font = doc.getFont().metadata
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code > 126 && !font.characterToGlyph(code)) return true
  }
  return false
}

async function drawChart(
  doc: jsPDF,
  chart: ParsedChart,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const { element } = chart
  doc.setFont(family, 'normal')
  if (needsFallback(doc, element.textContent ?? '')) {
    const png = await raster(chart)
    doc.addImage(new Uint8Array(await png.arrayBuffer()), 'PNG', x, y, width, height)
    return
  }
  element.setAttribute('width', String(width))
  element.setAttribute('height', String(height))
  for (const node of [element, ...element.querySelectorAll('text, tspan, [font-family]')]) {
    node.setAttribute('font-family', family)
    const weight = node.getAttribute('font-weight')
    if (weight)
      node.setAttribute('font-weight', Number(weight) >= 600 || weight === 'bold' ? 'bold' : 'normal')
  }
  await svg2pdf(element, doc, { x, y, width, height, loadImages: false, loadExternalStyleSheets: false })
}

export async function chartPDF(svg: string): Promise<Blob> {
  const chart = parseChart(svg)
  const doc = await createPDF([chart.width, chart.height], chart.width > chart.height)
  await drawChart(doc, chart, 0, 0, chart.width, chart.height)
  return doc.output('blob')
}

type Style = { size: number; line: number; color: string; bold?: boolean }
const title: Style = { size: 23, line: 30, bold: true, color: ink }
const heading: Style = { size: 14, line: 20, bold: true, color: accent }
const body: Style = { size: 10, line: 15, color: ink }
const caption: Style = { size: 9, line: 13, color: slate }
const cell: Style = { size: 9, line: 12, color: ink }
const header: Style = { ...cell, bold: true, color: '#ffffff' }

function typography(doc: jsPDF) {
  function apply(style: Style) {
    doc
      .setFont(family, style.bold ? 'bold' : 'normal')
      .setFontSize(style.size)
      .setTextColor(style.color)
  }

  function wrap(value: string, style: Style, width: number): string[] {
    apply(style)
    const text = value
      .replace(/\r\n?/g, '\n')
      .replace(/\t/g, '    ')
      .replace(/[\x00-\x09\x0b-\x1f\x7f]/g, '�')
    if (!needsFallback(doc, text)) return doc.splitTextToSize(text, width)
    // Reserve a full em per fallback glyph, without splitting surrogate pairs.
    return text.split('\n').flatMap((line) => {
      const parts = ['']
      let length = 0
      for (const char of line) {
        const advance = needsFallback(doc, char) ? style.size : doc.getTextWidth(char)
        if (length + advance > width) {
          parts.push('')
          length = 0
        }
        parts[parts.length - 1] += char
        length += advance
      }
      return parts
    })
  }

  function paint(value: string, style: Style, x: number, y: number, right = false, limit = 0) {
    if (!value) return
    apply(style)
    if (!needsFallback(doc, value)) {
      doc.text(value, x, y + style.size, { align: right ? 'right' : 'left' })
      return
    }
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Local fonts could not be rendered. Try the Markdown export.')
    const font = (style.bold ? 'bold ' : '') + style.size * 4 + 'px sans-serif'
    ctx.font = font
    canvas.width = Math.ceil(ctx.measureText(value).width) + 8
    canvas.height = Math.ceil(style.line * 4)
    ctx.font = font
    ctx.fillStyle = style.color
    ctx.fillText(value, 4, style.size * 4)
    const w = Math.min(limit || Infinity, canvas.width / 4)
    doc.addImage(canvas, 'PNG', right ? x - w : x, y, w, style.line)
  }
  return { wrap, paint }
}

export async function pdf(report: Report): Promise<Blob> {
  const rows = report.blocks.reduce((sum, b) => sum + (b.table?.rows.length ?? 0), 0)
  if (rows > 20000)
    throw new Error(
      'PDF export supports up to 20,000 table rows. Filter the analysis or download the complete Markdown report.',
    )
  const doc = await createPDF(report.paper.toLowerCase())
  doc.setProperties({ title: report.title, author: report.author, creator: 'StatLens Core' })
  const { wrap, paint } = typography(doc)
  const width = doc.internal.pageSize.getWidth() - 2 * margin
  const end = doc.internal.pageSize.getHeight() - bottom
  let y = top

  function next() {
    doc.addPage()
    y = top
  }

  function reserve(space: number) {
    if (y > top && y + space > end) next()
  }

  function paragraph(text: string, style: Style, keepAfter = 0) {
    if (!text) return
    const lines = wrap(text, style, width)
    const height = lines.length * style.line + keepAfter
    reserve(height <= end - top ? height : style.line * 2)
    lines.forEach((line, i) => {
      reserve(style.line + (i === lines.length - 1 ? keepAfter : 0))
      paint(line, style, margin, y, false, width)
      y += style.line
    })
    y += 6
  }

  // Split a wide table into labeled panels, carrying the first column into each.
  function drawTable(table: Table, indices: number[]) {
    const pad = 7
    const style = indices.length > 5 ? { ...cell, size: 8 } : cell
    const head = { ...header, size: style.size }
    const grouped = table.headers[0] === 'Group' && table.headers[1] === 'Metric'
    const weights = indices.map((column, i) => {
      if (table.headers[column] === 'Metric') return 2
      if (table.headers[column] === 'Unavailable reason') return 1.6
      return i === 0 && !grouped ? 1.8 : 1
    })
    const total = weights.reduce((sum, n) => sum + n, 0)
    const widths = weights.map((n) => (width * n) / total)
    function layout(row: Table['rows'][number], font: Style) {
      const cells = indices.map((column, i) => wrap(String(row[column] ?? ''), font, widths[i] - 2 * pad))
      const lines = Math.max(...cells.map((content) => content.length))
      return { cells, lines, height: lines * font.line + 10 }
    }
    function draw(row: ReturnType<typeof layout>, font: Style, fill: string, from = 0, count = row.lines) {
      const height = count * font.line + 10
      doc.setFillColor(fill).rect(margin, y, width, height, 'F')
      let x = margin
      row.cells.forEach((lines, i) => {
        const right = alignRight(table.headers[indices[i]], indices[i])
        const anchor = right ? x + widths[i] - pad : x + pad
        lines
          .slice(from, from + count)
          .forEach((line, n) => paint(line, font, anchor, y + 5 + n * font.line, right, widths[i] - 2 * pad))
        x += widths[i]
      })
      y += height
    }

    const labels = layout(table.headers, head)
    if (labels.height > end - top - 60)
      throw new Error('A table heading exceeds a PDF page. Shorten the label or export Markdown.')
    const capacity = end - top - labels.height
    reserve(labels.height + Math.min(capacity, table.rows[0] ? layout(table.rows[0], style).height : 0))
    draw(labels, head, ink)
    table.rows.forEach((row, index) => {
      const line = layout(row, style)
      // Keep ordinary rows intact. If a single row exceeds a full page, flow its
      // wrapped lines under the repeated column headers without truncating cells.
      let from = 0
      while (from < line.lines) {
        if (y + Math.min(line.height, capacity) > end) {
          next()
          draw(labels, head, ink)
        }
        const n = Math.min(line.lines - from, Math.floor((end - y - 10) / style.line))
        draw(line, style, index % 2 ? '#f2f5fa' : '#ffffff', from, n)
        from += n
      }
    })
    doc
      .setDrawColor(rule)
      .setLineWidth(0.6)
      .line(margin, y, margin + width, y)
    y += 8
  }

  const byline = [report.author, report.organization].filter(Boolean).join('   /   ')
  paragraph(report.title, title, byline ? 22 : 0)
  paragraph(byline, { ...body, color: slate })
  y += 14
  for (const block of report.blocks) {
    const chart = block.svg ? parseChart(block.svg) : undefined
    const scale = chart ? Math.min(width / chart.width, (end - top - 96) / chart.height) : 0
    const chartHeight = chart ? chart.height * scale : 0
    const captionHeight = block.caption ? wrap(block.caption, caption, width).length * caption.line + 6 : 0
    const chartSpace = chartHeight + 8 + Math.min(captionHeight, 70)
    // Keep short text sections such as an appendix on one page where possible.
    if (!chart && !block.table && block.paragraphs?.length) {
      const height =
        wrap(block.title, heading, width).length * heading.line +
        6 +
        block.paragraphs.reduce((sum, text) => sum + wrap(text, body, width).length * body.line + 6, 0)
      if (height <= end - top) reserve(height)
    }
    paragraph(block.title, heading, block.paragraphs?.length ? 45 : block.table ? 84 : chartSpace)
    for (const text of block.paragraphs ?? []) paragraph(text, body)
    if (block.table) {
      const table = block.table
      const columns = table.headers.map((_, i) => i)
      for (let i = 1; i < Math.max(2, columns.length); i += 6) {
        drawTable(table, [0, ...columns.slice(i, i + 6)])
      }
      if (table.caption) paragraph(table.caption, caption)
    }
    if (chart) {
      reserve(chartSpace)
      const w = chart.width * scale
      await drawChart(doc, chart, margin + (width - w) / 2, y, w, chartHeight)
      y += chartHeight + 8
    }
    if (block.caption) paragraph(block.caption, caption)
    y += 15
  }

  // Stamp furniture last so page totals include all table and note continuations.
  const pages = doc.getNumberOfPages()
  const footer = wrap(report.title, caption, width - 120)
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page)
    doc
      .setDrawColor(rule)
      .setLineWidth(0.6)
      .line(margin, 47, margin + width, 47)
      .line(margin, end + 13, margin + width, end + 13)
    doc.setDrawColor(accent).setLineWidth(1.6).setLineCap('round')
    doc.circle(margin + 8, 30, 6.6).line(margin + 13, 35, margin + 17, 39)
    for (const [i, h] of [2, 5.2, 3.4].entries()) {
      const x = margin + 5 + i * 3
      doc.line(x, 32, x, 32 - h)
    }
    paint('StatLens Core', { ...body, bold: true }, margin + 23, 25)
    paint('Analysis report', caption, margin + width, 25, true)
    paint(footer[0] + (footer.length > 1 ? '…' : ''), caption, margin, end + 23, false, width - 100)
    paint(`Page ${page} of ${pages}`, caption, margin + width, end + 23, true)
  }
  return doc.output('blob')
}
