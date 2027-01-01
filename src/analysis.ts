import { cell, type Parsed } from './import'
import { canonical, digest, engine, type Recipe, type Filter } from './model'
import { numeric, frequencies, pearson, type NumericSummary } from './stats'
import type { Table } from './exports'

export function matches(v: ReturnType<typeof cell>, { op, value }: Filter): boolean {
  if (op === 'is invalid') return v === undefined
  if (op === 'is missing') return v === null
  if (op === 'is valid') return v != null
  if (v == null) return false
  if (op === 'contains') return String(v).toLowerCase().includes(value.toLowerCase())
  const right = typeof v === 'number' ? Number(value) : value
  switch (op) {
    case 'is':
      return v === right
    case 'is not':
      return v !== right
    case '>':
      return v > right
    case '≥':
      return v >= right
    case '<':
      return v < right
    case '≤':
      return v <= right
  }
}
export function eligible(data: Parsed, r: Recipe) {
  const settings = { ...data.settings, missing: r.missing }
  const excluded = new Set(r.excluded)
  const indices: number[] = []
  data.rows.forEach((row, i) => {
    if (
      !excluded.has(i) &&
      r.filters.every((f) => matches(cell(row[f.field], r.columns[f.field], settings), f))
    )
      indices.push(i)
  })
  return indices
}
export function problem(r: Recipe) {
  if (r.view === 'Categories' && r.cat < 0) return 'Choose a nonnumeric column for the frequency table.'
  if (['Distribution', 'Groups', 'Relationship'].includes(r.view) && r.x < 0)
    return 'This analysis needs a numeric variable.'
  if (r.view === 'Groups' && r.by < 0) return 'Choose a categorical or boolean column for grouping.'
  if (r.view === 'Relationship' && r.y < 0)
    return 'Choose two different numeric variables for a relationship.'
}
export type Group = { name: string; count: number; missing: number; invalid: number; stats: NumericSummary }
export type Point = { x: number; y: number; row: number }
export async function analyze(data: Parsed, recipe: Recipe, hash: string, includeIndices = true) {
  const r = structuredClone(recipe)
  const settings = { ...data.settings, missing: r.missing }
  // The edge cache is a derived chart result. Only source and recipe inputs
  // participate in the analysis identity, so a restored lens reproduces it.
  const { binEdges, ...inputs } = r
  const id = await digest(new TextEncoder().encode(canonical({ hash, engine, settings, r: inputs })))
  const indices = eligible(data, r)
  const source = data.rows.length,
    considered = indices.length
  const counts = { source, considered, excluded: source - considered, valid: 0, missing: 0, invalid: 0 }
  const values: number[] = [],
    labels: string[] = [],
    pairs: Point[] = []
  const grouped = new Map<string | null | undefined, { values: number[]; missing: number; invalid: number }>()
  const isGroup = r.view === 'Groups',
    isRel = r.view === 'Relationship',
    isCat = r.view === 'Categories'
  const warnings: string[] = [...data.warnings]
  let error = problem(r)
  if (!error && r.view !== 'Overview' && r.view !== 'Data table')
    for (const i of indices) {
      const read = (j: number) => cell(data.rows[i][j], r.columns[j], settings)
      const a = read(isCat ? r.cat : r.x)
      const b = isRel ? read(r.y) : 0
      let group: ReturnType<typeof grouped.get>
      if (isGroup && !error) {
        const label = read(r.by) as string | null | undefined
        group = grouped.get(label)
        if (!group) {
          if (grouped.size >= 1000) {
            error = 'More than 1,000 groups. Filter the data or choose another grouping variable.'
            grouped.clear()
          } else {
            group = { values: [], missing: 0, invalid: 0 }
            grouped.set(label, group)
          }
        }
      }
      if (a === undefined || b === undefined) {
        counts.invalid++
        if (group) group.invalid++
      } else if (a === null || b === null) {
        counts.missing++
        if (group) group.missing++
      } else {
        counts.valid++
        if (isCat) labels.push(String(a))
        else if (isRel) pairs.push({ x: +a, y: +b, row: i + 1 })
        else {
          values.push(+a)
          group?.values.push(+a)
        }
      }
    }
  function groupName(key: string | null | undefined) {
    if (typeof key === 'string') return key
    const base = key === null ? '[Missing group]' : '[Invalid group]'
    let name = base,
      suffix = 2
    while (grouped.has(name)) name = base + ' (' + suffix++ + ')'
    return name
  }
  const groups: Group[] = Array.from(grouped, ([key, g]) => ({
    name: groupName(key),
    count: g.values.length + g.missing + g.invalid,
    missing: g.missing,
    invalid: g.invalid,
    stats: numeric(g.values, r.percentiles),
  }))
  if (grouped.has(null) || grouped.has(undefined))
    warnings.push('Missing and invalid group labels are shown as separate groups.')
  // Source order fixes a category's palette position independently of row filters and frequency order.
  const colors = new Map<string, number>()
  const j = isGroup ? r.by : isCat ? r.cat : -1
  if (j >= 0) {
    for (const row of data.rows) {
      const label = cell(row[j], r.columns[j], settings)
      if (typeof label === 'string' && !colors.has(label)) colors.set(label, colors.size % 8)
      if (colors.size === 1000) break
    }
  }
  const stats = numeric(values, r.percentiles, r.bins ?? undefined)
  if (binEdges && r.view === 'Distribution') {
    const fresh = stats.histogram.edges
    if (binEdges.length === fresh.length && binEdges.every((edge, i) => edge === fresh[i])) {
      stats.histogram.edges = binEdges.slice()
    } else {
      warnings.push(
        'Saved histogram edges do not match these observations or settings. Edges were recalculated.',
      )
    }
  }
  const freq = frequencies(labels, considered)
  const correlation = pearson(pairs)
  const scatter =
    pairs.length > 2500
      ? Array.from({ length: 2500 }, (_, i) => pairs[Math.floor((i * pairs.length) / 2500)])
      : pairs
  if (scatter.length < pairs.length)
    warnings.push('Showing 2,500 evenly spaced pairs in source order. Pearson r uses all valid pairs.')
  if (isCat && freq.distinct > 12)
    warnings.push('Chart displays the 12 most frequent categories. All categories are included in the table.')
  if (isGroup && groups.length > 10)
    warnings.push('Box plots show the first 10 groups in source order. Tables include every group.')
  if (counts.invalid)
    warnings.push(counts.invalid + ' invalid ' + (isRel ? 'pairs' : 'observations') + ' excluded.')
  warnings.push(...stats.warnings, ...new Set(groups.flatMap((g) => g.stats.warnings)))
  const ecdf: { value: number; fraction: number }[] = []
  if (r.view === 'Distribution' && r.chart === 'ECDF') {
    if (stats.count > 30000)
      error =
        'The step chart supports up to 30,000 observations. Select a histogram or box plot, or apply a filter.'
    else
      values
        .sort((a, b) => a - b)
        .forEach((v, i) => {
          if (values[i + 1] !== v) ecdf.push({ value: v, fraction: (i + 1) / values.length })
        })
  }
  return {
    id,
    hash,
    engine,
    colors,
    recipe: r,
    created: new Date().toISOString(),
    counts,
    warnings,
    error,
    stats,
    freq,
    groups,
    correlation,
    scatter,
    ecdf,
    indices: includeIndices && (r.view === 'Data table' || r.view === 'Overview') ? indices : [],
  }
}
export type Snapshot = Awaited<ReturnType<typeof analyze>>
export function fmt(value: number | null, digits = 2) {
  if (value === null || !Number.isFinite(value)) return '—'
  if (Math.abs(value) >= 1e9 || (value !== 0 && Math.abs(value) < Math.pow(10, -digits) / 2))
    return value.toExponential(Math.max(2, digits))
  return value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}
export function metricRows(s: NumericSummary) {
  const rows: [string, number | null, string][] = []
  const names: Record<string, string> = {
    range: 'Range',
    mean: 'Mean',
    median: 'Median',
    sum: 'Sum',
    sampleVariance: 'Sample variance',
    populationVariance: 'Population variance',
    sampleSD: 'Sample standard deviation',
    populationSD: 'Population standard deviation',
    mad: 'Median absolute deviation (unscaled)',
    q1: 'First quartile (Q1)',
    q3: 'Third quartile (Q3)',
    iqr: 'Interquartile range',
    lowerFence: 'Lower fence',
    upperFence: 'Upper fence',
    lowerWhisker: 'Lower whisker',
    upperWhisker: 'Upper whisker',
  }
  Object.keys(s.methods).forEach((k) =>
    rows.push([names[k] || s.methods[k], s[k as keyof NumericSummary] as number | null, s.reasons[k] || '']),
  )
  s.percentiles.forEach((p) =>
    rows.push(['Percentile ' + Number((p.p * 100).toPrecision(12)), p.value, p.reason || '']),
  )
  if (s.modes.length) s.modes.forEach((m) => rows.push(['Mode (frequency ' + s.modeFrequency + ')', m, '']))
  else rows.push(['Mode', null, s.count ? 'No repeated values' : 'No valid observations'])
  rows.push(['Potential outliers', s.outliers.length, ''])
  return rows
}
export function summaryTable(s: Snapshot): Table {
  const c = s.counts
  if (s.recipe.view === 'Categories')
    return {
      headers: ['Category', 'Count', '% of valid', '% of considered'],
      rows: s.freq.rows.map((x) => [x.value, x.count, x.percentValid, x.percentAll]),
    }
  if (s.recipe.view === 'Relationship')
    return {
      headers: ['Metric', 'Value', 'Unavailable reason'],
      rows: [
        ['Complete pairs', c.valid, ''],
        ['Missing', c.missing, ''],
        ['Invalid', c.invalid, ''],
        ['Pearson r', s.correlation.r, s.correlation.reason || ''],
      ],
    }
  if (s.recipe.view === 'Groups')
    return {
      headers: ['Group', 'Metric', 'Value', 'Unavailable reason'],
      rows: s.groups.flatMap((g) => [
        [g.name, 'Valid', g.stats.count, ''],
        [g.name, 'Missing', g.missing, ''],
        [g.name, 'Invalid', g.invalid, ''],
        ...metricRows(g.stats).map((row) => [g.name, ...row]),
      ]),
    }
  return {
    headers: ['Metric', 'Value', 'Unavailable reason'],
    rows: [
      ['Source rows', c.source, ''],
      ['Excluded', c.excluded, ''],
      ['Considered', c.considered, ''],
      ['Valid', c.valid, ''],
      ['Missing', c.missing, ''],
      ['Invalid', c.invalid, ''],
      ...metricRows(s.stats),
    ],
  }
}
export function chartTable(s: Snapshot): Table {
  const h = s.stats.histogram
  if (s.recipe.view === 'Relationship')
    return {
      headers: ['Source row', s.recipe.columns[s.recipe.x].name, s.recipe.columns[s.recipe.y].name],
      rows: s.scatter.map((p) => [p.row, p.x, p.y]),
    }
  if (s.recipe.view === 'Categories') return summaryTable(s)
  if (s.recipe.view === 'Groups' || s.recipe.chart === 'Box plot')
    return {
      headers: ['Series', 'Lower whisker', 'Q1', 'Median', 'Q3', 'Upper whisker', 'Flagged'],
      rows: (s.recipe.view === 'Groups'
        ? s.groups
        : [{ name: s.recipe.columns[s.recipe.x].name, stats: s.stats }]
      ).map((g) => [
        g.name,
        g.stats.lowerWhisker,
        g.stats.q1,
        g.stats.median,
        g.stats.q3,
        g.stats.upperWhisker,
        g.stats.outliers.length,
      ]),
    }
  if (s.recipe.chart === 'ECDF')
    return { headers: ['Value', 'Cumulative fraction'], rows: s.ecdf.map((x) => [x.value, x.fraction]) }
  return {
    headers: ['From (inclusive)', 'To', 'Right edge', 'Count'],
    rows: h.counts.map((n, i) => [
      h.edges[i],
      h.edges[i + 1],
      i === h.counts.length - 1 ? 'Inclusive' : 'Exclusive',
      n,
    ]),
  }
}
