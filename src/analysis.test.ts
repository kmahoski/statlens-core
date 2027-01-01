import { describe, expect, it } from 'vitest'
import { analyze, chartTable, summaryTable } from './analysis'
import { parse } from './import'
import { createProject, pairOfItems, uid, type Recipe } from './model'
import { plot } from './plot'
import { prepareReport } from './reportModel'
import { portable, unpack } from './storage'

const table = 'X,Y,Group\n1,2,A\n2,4,B\n2,,A\n3,6,B\n100,200,C\n,12,\nbad,,A'
async function fixture(input = table) {
  const bytes = new TextEncoder().encode(input)
  const data = parse(bytes, { header: true, delimiter: ',' })
  const project = await createProject('Study.csv', bytes, data)
  const run = (options: Partial<Recipe> = {}) =>
    analyze(data, { ...project.recipe, ...options }, project.hash)
  return { project, bytes, data, run }
}

describe('analysis snapshots', () => {
  it('uses variable-specific eligible cases and accounts for overlapping filters and exclusions once', async () => {
    const { run, project } = await fixture()
    const x = await run()
    expect(x.counts).toEqual({ source: 7, considered: 7, valid: 5, missing: 1, invalid: 1, excluded: 0 })
    expect(summaryTable(x).rows).toEqual(
      expect.arrayContaining([
        ['Mean', 21.6, ''],
        ['First quartile (Q1)', 2, ''],
        ['Third quartile (Q3)', 3, ''],
        ['Mode (frequency 2)', 2, ''],
        ['Potential outliers', 1, ''],
      ]),
    )
    const subset = await run({ filters: [{ field: 2, op: 'is', value: 'A' }], excluded: [0, 1] })
    expect(subset.counts).toEqual({ source: 7, considered: 2, excluded: 5, valid: 1, invalid: 1, missing: 0 })
    expect(subset.id).not.toBe(x.id)
    expect(summaryTable(subset).rows).toContainEqual([
      'Sample variance',
      null,
      'Requires at least 2 observations.',
    ])
    project.recipe.columns[0].name = 'Renamed later'
    expect(x.recipe.columns[0].name).toBe('X')
  })

  it('retains distinct reasons for no eligible, entirely missing and entirely invalid inputs', async () => {
    const { run } = await fixture()
    for (const [op, missing, invalid] of [
      ['is missing', 1, 0],
      ['is invalid', 0, 1],
      ['>', 0, 0],
    ] as const) {
      const s = await run({ filters: [{ field: 0, op, value: '999' }] })
      expect(s.counts).toMatchObject({ valid: 0, missing, invalid, considered: missing + invalid })
      expect(summaryTable(s).rows).toContainEqual(['Mean', null, 'No valid observations.'])
    }
  })

  it('uses explicit denominators and separates missing keys from literal category labels', async () => {
    const { run } = await fixture('X,Group\n1,A\n3,A\n5,[Missing group]\n7,')
    const freq = await run({ view: 'Categories' })
    expect(summaryTable(freq).rows[0]).toEqual(['A', 2, 200 / 3, 50])
    expect(chartTable(freq)).toEqual(summaryTable(freq))
    const groups = await run({ view: 'Groups' })
    expect(groups.groups.map((g) => [g.name, g.stats.mean])).toEqual([
      ['A', 2],
      ['[Missing group]', 5],
      ['[Missing group] (2)', 7],
    ])
    expect(summaryTable(groups).rows).toContainEqual(['A', 'Sample variance', 2, ''])
    expect(chartTable(groups).rows[0]).toEqual(['A', 1, 1.5, 2, 2.5, 3, 0])
  })

  it('does not report partial group results after the group limit', async () => {
    const input = 'X,Group\n' + Array.from({ length: 1002 }, (_, i) => i + ',Group ' + i).join('\n')
    const { run } = await fixture(input)
    const s = await run({ view: 'Groups' })
    expect(s.error).toMatch(/1,000 groups/)
    expect(s.groups).toEqual([])
    expect(s.counts.valid).toBe(1002)
    expect(chartTable(s).rows).toEqual([])
  })

  it('handles complete pairs, paired invalidity precedence and sampled display separately', async () => {
    const { run } = await fixture()
    const s = await run({ view: 'Relationship' })
    expect(s.counts).toMatchObject({ valid: 4, missing: 2, invalid: 1 })
    expect(summaryTable(s).rows).toContainEqual(['Pearson r', 1, ''])
    expect(chartTable(s).rows).toEqual([
      [1, 1, 2],
      [2, 2, 4],
      [4, 3, 6],
      [5, 100, 200],
    ])
    const full = Array.from({ length: 2501 }, (_, i) => i + ',' + (i === 2500 ? -1e8 : i))
    const large = await fixture('X,Y\n' + full.join('\n'))
    const rel = await large.run({ view: 'Relationship' })
    expect(rel.scatter).toHaveLength(2500)
    expect(rel.scatter.at(-1)?.row).toBe(2500)
    expect(rel.warnings.join(' ')).toMatch(/2,500/)
    expect(rel.correlation.count).toBe(2501)
    expect(rel.correlation.r!).toBeLessThan(0)
    expect((await large.run({ view: 'Relationship' })).scatter).toEqual(rel.scatter)
  })
})

describe('chart and report reproducibility', () => {
  it('matches tabular alternatives to histogram, boxplot and empirical step chart data', async () => {
    const { run } = await fixture()
    const histogram = await run({ bins: 2 })
    expect(chartTable(histogram).rows).toEqual([
      [1, 50.5, 'Exclusive', 4],
      [50.5, 100, 'Inclusive', 1],
    ])
    const box = await run({ chart: 'Box plot' })
    expect(chartTable(box).rows).toEqual([['X', 1, 2, 2, 3, 3, 1]])
    expect(plot(box, 640, 400, true, false)).toContain('Potential outlier · 100')
    const steps = await run({ chart: 'ECDF' })
    expect(chartTable(steps).rows).toEqual([
      [1, 0.2],
      [2, 0.6],
      [3, 0.8],
      [100, 1],
    ])
    expect(plot(steps)).toMatch(/<path d="M[^"]+H[^"]+V[^"]+H/)
    for (const chart of [box, histogram, steps]) {
      expect(plot(chart)).toContain('5 valid, 1 missing, 1 invalid')
      expect(plot(chart)).not.toMatch(/NaN|Infinity/)
    }
  })

  it('accepts current saved edges and replaces stale or malformed edges with a warning', async () => {
    const { run } = await fixture()
    const initial = await run({ bins: 2 })
    const saved = await run({ bins: 2, binEdges: initial.stats.histogram.edges })
    expect(saved.id).toBe(initial.id)
    expect(saved.warnings).toEqual(initial.warnings)
    for (const edges of [[], [1, 2, 100], [100, 50.5, 1], [1, 50.5, 101]]) {
      const stale = await run({ bins: 2, binEdges: edges })
      expect(stale.id).toBe(initial.id)
      expect(stale.stats.histogram).toEqual(initial.stats.histogram)
      expect(stale.warnings.join(' ')).toMatch(/edges do not match/)
    }
    const filtered = await run({ bins: 2, excluded: [4], binEdges: initial.stats.histogram.edges })
    expect(filtered.stats.histogram.edges).toEqual([1, 2, 3])
    expect(filtered.warnings.join()).toMatch(/recalculated/)
  })

  it('restores the same lens, analysis, plots and report values in a portable copy', async () => {
    const { project, bytes, run } = await fixture()
    const first = await run()
    const cached = { ...first.recipe, binEdges: first.stats.histogram.edges }
    project.lenses = [{ id: uid(), name: 'Distribution', recipe: cached }]
    project.report.items = [
      ...pairOfItems(cached),
      { id: uid(), title: 'Methods', include: true, type: 'methods' },
    ]
    const copy = await unpack(new Uint8Array(await (await portable(project, bytes)).arrayBuffer()))
    expect(copy.project.id).not.toBe(project.id)
    expect(copy.project.report).toEqual(project.report)
    expect(copy.project.lenses[0].recipe.binEdges).toEqual(first.stats.histogram.edges)
    const restored = await Promise.all(
      copy.project.report.items.flatMap((item) =>
        item.recipe ? [analyze(copy.data, item.recipe, copy.project.hash, false)] : [],
      ),
    )
    expect(restored.map((s) => s.id)).toEqual([first.id, first.id])
    const report = prepareReport(copy.project, restored)
    expect(report.blocks[0].svg).toEqual(plot(first))
    expect(report.blocks[1].table?.rows).toContainEqual(['Mean', '21.60'])
    expect(report.blocks[2].paragraphs?.join(' ')).toContain(first.id)
    expect(report.blocks[2].paragraphs?.join(' ')).toContain(first.stats.histogram.method)
    copy.project.report.items[0].recipe!.bins = 1
    expect(() => prepareReport(copy.project, restored)).toThrow(/Updating/)
  })
})

it('uses the same category color across view and filter changes', async () => {
  const { run } = await fixture()
  const all = await run({ view: 'Categories' })
  const subset = await run({ view: 'Groups', filters: [{ field: 2, op: 'is', value: 'B' }] })
  expect(subset.colors.get('B')).toBe(all.colors.get('B'))
  expect(plot(subset)).toContain('#16887d')
})

it('draws a single readable value for a constant series and escapes axis text', async () => {
  const { run } = await fixture('"<X & Y>",Group\n4.72,A\n4.72,B\n4.72,B')
  const svg = plot(await run({ chart: 'Box plot' }))
  expect(svg).toContain('&lt;X &amp; Y&gt;')
  expect(svg).not.toMatch(/NaN|Infinity|<X & Y>/)
  expect((svg.match(/>4.72<\/text>/g) || []).length).toBeLessThanOrEqual(2)
})
