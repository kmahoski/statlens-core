import { fmt, summaryTable, type Snapshot } from './analysis'
import type { Block, Report, Table } from './exports'
import { analysisTitle, canonical, chartName, engine, type Project, type Recipe } from './model'
import { plot } from './plot'
import { examples } from './samples'

const number = new Intl.NumberFormat('en-US').format
const label = (project: Project) => project.source.split(/[\\/]/).pop() || 'Imported data'
// Editing an author or note should not rebuild a long frequency table or scatter plot.
const previewTables = new WeakMap<Snapshot, Table>()
const charts = new WeakMap<Snapshot, string>()
const integerMetric =
  /^(Source rows|Excluded|Considered|Valid|Complete pairs|Missing|Invalid|Potential outliers)$/

function displayTable(s: Snapshot, preview: boolean): Table {
  const cached = previewTables.get(s)
  if (preview && cached) return cached
  const { headers, rows } = summaryTable(s)
  const reason = headers.indexOf('Unavailable reason')
  const hideReason = reason >= 0 && rows.every((row) => !row[reason])
  const count = preview ? Math.min(60, rows.length) : rows.length
  const table: Table = {
    headers: hideReason ? headers.slice(0, reason) : headers,
    rows: rows.slice(0, count).map((row) =>
      (hideReason ? row.slice(0, reason) : row).map((value, i) => {
        if (value === null) return '—'
        if (typeof value === 'string') return value
        if (headers[i] === 'Count' || (headers[i] === 'Value' && integerMetric.test(String(row[i - 1]))))
          return number(value)
        return fmt(value, row[i - 1] === 'Pearson r' ? Math.max(3, s.recipe.prec) : s.recipe.prec)
      }),
    ),
  }
  if (count < rows.length)
    table.caption =
      'Preview shows the first 60 of ' + number(rows.length) + ' rows. Exports include the complete table.'
  if (!count) table.caption = 'No rows are available for this table.'
  if (preview) previewTables.set(s, table)
  return table
}

function counts(s: Snapshot) {
  const c = s.counts
  return (
    number(c.valid) +
    (s.recipe.view === 'Relationship' ? ' complete pairs' : ' valid') +
    ' · ' +
    number(c.missing) +
    ' missing · ' +
    number(c.invalid) +
    ' invalid · ' +
    number(c.considered) +
    ' considered'
  )
}

function filters(r: Recipe) {
  return (
    r.filters
      .map((f) => {
        const value = ['is missing', 'is invalid', 'is valid'].includes(f.op)
          ? ''
          : ' ' + JSON.stringify(f.value)
        return r.columns[f.field].name + ' ' + f.op + value
      })
      .join(' and ') || 'none'
  )
}

function methods(project: Project, analyses: Snapshot[], sourceRows?: number) {
  const { settings } = project
  const text = [
    label(project) + (sourceRows == null ? '' : ' · ' + number(sourceRows) + ' source rows') + ' · ' + engine,
    'Source SHA-256  ' + project.hash,
    'Import uses ' +
      settings.encoding +
      ', decimal ' +
      JSON.stringify(settings.decimal) +
      ', grouping ' +
      (settings.grouping ? JSON.stringify(settings.grouping) : 'none') +
      ' and ' +
      settings.date +
      ' dates.',
  ]
  if (analyses.length)
    text.push(
      'Each variable uses its own valid observations. Missing and invalid values are excluded for that variable. Pearson correlation uses complete pairs. Missing and invalid group labels form separate groups.',
      'Sample variance uses n − 1 and population variance uses n. Standard deviations use the corresponding square roots. Quantiles use Hyndman–Fan type 7 linear interpolation. Median absolute deviation is unscaled.',
      'Skewness uses adjusted Fisher–Pearson and kurtosis uses bias-corrected Fisher excess. Potential outliers beyond the 1.5 × IQR fences are retained unless explicitly excluded. Whiskers end at observed values within the fences.',
    )
  for (const s of analyses) {
    const r = s.recipe
    const trims = r.columns.filter((c) => c.trim)
    const trimmed =
      trims.length === r.columns.length ? 'all columns' : trims.map((c) => c.name).join(', ') || 'none'
    const exclusions = [...new Set(r.excluded)]
    const excluded =
      exclusions.length > 50
        ? number(exclusions.length) + ' (see project for row IDs)'
        : exclusions.map((i) => i + 1).join(', ') || 'none'
    const hist = s.stats.histogram
    const binning =
      r.view === 'Distribution' && r.chart === 'Histogram' && hist.counts.length
        ? '\n' +
          hist.method +
          ' · ' +
          hist.counts.length +
          ' bins. Left edges included, right edges excluded except the final edge.'
        : ''
    text.push(
      analysisTitle(r) +
        ' · ' +
        chartName(r) +
        ' · ' +
        s.created.slice(0, 19).replace('T', ' ') +
        ' UTC\n' +
        counts(s) +
        ' · ' +
        number(s.counts.excluded) +
        ' excluded\n' +
        'Filters  ' +
        filters(r) +
        '\nExplicitly excluded source rows  ' +
        excluded +
        '\nMissing values  empty cells' +
        (r.missing.length ? ' and ' + r.missing.map((v) => JSON.stringify(v)).join(', ') : '') +
        '\nTrim whitespace  ' +
        trimmed +
        binning +
        '\nAnalysis SHA-256  ' +
        s.id,
    )
    for (const warning of s.warnings) text.push('Warning · ' + warning)
  }
  return text
}

// Preview and both download formats consume the exact same ordered snapshot set.
export function prepareReport(
  project: Project,
  snapshots: Snapshot[],
  sourceRows?: number,
  preview = false,
): Report {
  const { items, title, author, organization, paper } = project.report
  const records = sourceRows ?? snapshots[0]?.counts.source
  const analyses = new Map<string, Snapshot>()
  const lookup = new Map<string, Snapshot>()
  let i = 0
  for (const item of items) {
    if (!item.recipe) continue
    const s = snapshots[i++]
    if (
      !s ||
      s.hash !== project.hash ||
      s.engine !== engine ||
      canonical(s.recipe) !== canonical(item.recipe)
    ) {
      throw new Error('Updating the report for the current analysis…')
    }
    if (item.include) {
      analyses.set(s.id, s)
      lookup.set(item.id, s)
    }
  }
  const blocks: Block[] = []
  for (const item of items) {
    if (!item.include) continue
    const block: Block = { title: item.title }
    if (item.type === 'note') {
      block.title = item.title && item.title !== 'User note' ? 'User note · ' + item.title : 'User note'
      block.paragraphs = [item.note ?? '']
    } else if (item.type === 'overview') {
      const origin = examples[project.sample] ? 'Synthetic example · ' : ''
      block.paragraphs = [
        origin +
          label(project) +
          (records == null ? '' : ' · ' + number(records) + ' source rows') +
          ' · ' +
          number(project.recipe.columns.length) +
          ' columns',
      ]
    } else if (item.type === 'methods') {
      block.paragraphs = methods(project, [...analyses.values()], records)
    } else {
      const s = lookup.get(item.id)
      if (!s) throw new Error('This report block has no analysis. Remove it and add the analysis again.')
      if (s.error)
        throw new Error(
          item.title + ' · ' + s.error + ' Hide this block or replace it with an updated analysis.',
        )
      if (item.type === 'table') {
        block.table = displayTable(s, preview)
      } else if (s.counts.valid > 0) {
        block.svg = charts.get(s) ?? plot(s)
        charts.set(s, block.svg)
        block.caption = [counts(s), ...s.warnings].join('\n')
      } else block.paragraphs = ['No valid observations are available for this chart.', counts(s)]
    }
    blocks.push(block)
  }
  return { title: title.trim() || 'Untitled report', author, organization, paper, blocks }
}
