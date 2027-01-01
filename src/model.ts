import { z } from 'zod'
import type { Parsed, Column } from './import'
import { examples } from './samples'

export const engine = 'StatLens Web 2.0 · engine 1'
export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4)), (v) => v.toString(16).padStart(8, '0')).join('')
export const kinds = ['numeric', 'categorical', 'boolean', 'date', 'identifier', 'text'] as const
export const operators = [
  'is',
  'is not',
  'contains',
  '>',
  '≥',
  '<',
  '≤',
  'is missing',
  'is invalid',
  'is valid',
] as const
export const views = [
  'Distribution',
  'Categories',
  'Groups',
  'Relationship',
  'Overview',
  'Data table',
] as const
const id = z.string().regex(/^[a-f0-9]{32}$/)
const col = z.object({
  id: z.string(),
  name: z.string().min(1),
  original: z.string(),
  kind: z.enum(kinds),
  trim: z.boolean(),
})
const idx = z.number().int().min(-1).max(999)
const filter = z.object({ field: idx.min(0), op: z.enum(operators), value: z.string() })
const settings = z.object({
  delimiter: z.enum([',', ';', '|', '\t', 'single']),
  header: z.boolean(),
  encoding: z.string().max(64),
  decimal: z.enum(['.', ',']),
  grouping: z.string().max(1),
  missing: z.array(z.string()),
  date: z.enum(['ISO', 'DMY', 'MDY']),
  trim: z.boolean(),
  pad: z.boolean(),
})
const recipe = z.object({
  view: z.enum(views),
  x: idx,
  y: idx,
  cat: idx,
  by: idx,
  chart: z.enum(['Histogram', 'Box plot', 'ECDF']),
  bins: z.number().int().min(1).max(100).nullable(),
  prec: z.number().int().min(0).max(8),
  binEdges: z.array(z.number()).max(101).optional(),
  percentiles: z.array(z.number().min(0).max(1)).max(20),
  mean: z.boolean(),
  median: z.boolean(),
  filters: z.array(filter).max(30),
  excluded: z.array(z.number().int().nonnegative()).max(500000),
  columns: z.array(col).min(1).max(1000),
  missing: z.array(z.string()),
  policy: z.literal('Available cases, complete pairs'),
  estimator: z.literal('Sample SD, type 7 quantiles'),
})
const item = z.object({
  id,
  title: z.string(),
  include: z.boolean(),
  type: z.enum(['overview', 'table', 'chart', 'note', 'methods']),
  recipe: recipe.optional(),
  note: z.string().optional(),
})
export const projectSchema = z.object({
  format: z.literal(1),
  id,
  name: z.string().min(1),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  source: z.string(),
  sample: z.number().int().min(-1).max(2),
  settings,
  recipe,
  lenses: z.array(z.object({ id, name: z.string(), recipe })),
  report: z.object({
    title: z.string(),
    author: z.string(),
    organization: z.string(),
    paper: z.enum(['A4', 'Letter']),
    items: z.array(item).max(200),
  }),
})
export type Recipe = z.infer<typeof recipe>
export type View = Recipe['view']
export type Filter = z.infer<typeof filter>
export type Item = z.infer<typeof item>
export type Project = z.infer<typeof projectSchema>
export type Lens = Project['lenses'][number]
export type DocumentData = { project: Project; source: Uint8Array; data: Parsed; rev: number }

export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => JSON.stringify(k) + ':' + canonical(v))
        .join(',') +
      '}'
    )
  return JSON.stringify(value)
}
export async function digest(bytes: Uint8Array) {
  if (!globalThis.crypto?.subtle) {
    const { sha256 } = await import('@noble/hashes/sha2.js')
    return Array.from(sha256(bytes), (x) => x.toString(16).padStart(2, '0')).join('')
  }
  const buf = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)
  return Array.from(new Uint8Array(buf), (x) => x.toString(16).padStart(2, '0')).join('')
}
export function normalize(r: Recipe): Recipe {
  const ns = r.columns.flatMap((c, i) => (c.kind === 'numeric' ? [i] : []))
  const cats = r.columns.flatMap((c, i) => (c.kind !== 'numeric' ? [i] : []))
  const groups = cats.filter((i) => ['categorical', 'boolean'].includes(r.columns[i].kind))
  const x = ns.includes(r.x) ? r.x : (ns[0] ?? -1)
  return {
    ...r,
    x,
    y: ns.includes(r.y) && r.y !== x ? r.y : (ns.find((i) => i !== x) ?? -1),
    cat: cats.includes(r.cat) ? r.cat : (cats[0] ?? -1),
    by: groups.includes(r.by) ? r.by : (groups[0] ?? -1),
  }
}
export function pairOfItems(r: Recipe): Item[] {
  const title = analysisTitle(r)
  return (['chart', 'table'] as const).map((type) => ({
    id: uid(),
    type,
    recipe: r,
    title: title + (type === 'chart' ? ' · ' + chartName(r) : ' · Summary'),
    include: true,
  }))
}
export function chartName(r: Recipe) {
  return r.view === 'Distribution'
    ? r.chart
    : r.view === 'Categories'
      ? 'Frequencies'
      : r.view === 'Relationship'
        ? 'Scatter plot'
        : 'Box plots'
}
export function fieldName(c: Column | undefined) {
  return c?.name || 'Select variable'
}
export function analysisTitle(r: Recipe) {
  const name = (i: number) => fieldName(r.columns[i])
  if (r.view === 'Categories') return name(r.cat)
  if (r.view === 'Groups') return name(r.x) + ' by ' + name(r.by)
  if (r.view === 'Relationship') return name(r.x) + ' vs. ' + name(r.y)
  return name(r.x)
}
export async function createProject(
  source: string,
  bytes: Uint8Array,
  data: Parsed,
  sample = -1,
): Promise<Project> {
  const name = examples[sample]?.name || source.replace(/\.(csv|tsv|txt)$/i, '') || 'Untitled project'
  const recipe = normalize({
    view: data.columns.some((c) => c.kind === 'numeric') ? 'Distribution' : 'Categories',
    columns: data.columns,
    x: -1,
    y: -1,
    cat: -1,
    by: -1,
    chart: 'Histogram',
    bins: null,
    prec: 2,
    percentiles: [0.05, 0.95],
    mean: true,
    median: true,
    filters: [],
    excluded: [],
    missing: data.settings.missing,
    policy: 'Available cases, complete pairs',
    estimator: 'Sample SD, type 7 quantiles',
  })
  const lenses: Lens[] = []
  if (sample === 0) {
    lenses.push(
      { id: uid(), name: 'Duration by topic', recipe: { ...recipe, view: 'Groups' } },
      { id: uid(), name: 'Practice scores', recipe: { ...recipe, x: 3, y: 0 } },
    )
  }
  const items: Item[] = [
    { id: uid(), type: 'overview', title: 'Dataset overview', include: true },
    ...pairOfItems(recipe),
    { id: uid(), type: 'methods', title: 'Methods and provenance', include: true },
  ]
  return {
    id: uid(),
    format: 1,
    name,
    hash: await digest(bytes),
    source,
    sample,
    settings: data.settings,
    recipe,
    lenses,
    report: { title: name + ' report', author: '', organization: '', paper: 'A4', items },
  }
}
