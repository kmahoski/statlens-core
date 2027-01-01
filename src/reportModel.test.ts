import { expect, it } from 'vitest'
import { analyze, fmt } from './analysis'
import { parse } from './import'
import { createProject, pairOfItems, uid } from './model'
import { prepareReport } from './reportModel'
import { example } from './samples'
import { portable, unpack } from './storage'

it('reopens recipes, respects ordering and inclusion, and renders the same results and methods', async () => {
  const source = example(0)
  const project = await createProject('Study.csv', source, parse(source), 0)
  const recipe = project.recipe
  recipe.excluded = [0, 2]
  recipe.filters = [{ field: 0, op: '≥', value: '30' }]
  const [overview, chart, table, methods] = project.report.items
  const note = { type: 'note' as const, id: uid(), title: 'User note', note: 'First pass', include: true }
  project.report.items = [note, table, { ...overview, include: false }, chart, methods]
  const reopened = await unpack(new Uint8Array(await (await portable(project, source)).arrayBuffer()))
  const s = await analyze(reopened.data, reopened.project.recipe, reopened.project.hash)
  const report = prepareReport(reopened.project, [s, s])
  expect(report.blocks.map((b) => b.title)).toEqual([note.title, table.title, chart.title, methods.title])
  expect(report.blocks[0].paragraphs).toEqual(['First pass'])
  expect(report.blocks[1].table?.rows.find((row) => row[0] === 'Mean')?.[1]).toEqual(
    fmt(s.stats.mean, recipe.prec),
  )
  expect(report.blocks[2].svg).toContain('<svg')
  expect(report.blocks[2].caption).toContain(s.counts.valid + ' valid')
  const appendix = report.blocks[3].paragraphs!.join('\n')
  for (const fragment of [
    'Study.csv',
    project.hash,
    s.engine,
    s.id,
    '≥ "30"',
    '1, 3',
    'type 7',
    s.created.slice(0, 10),
  ]) {
    expect(appendix).toContain(fragment)
  }
  expect(appendix.match(/Analysis SHA-256/g)).toHaveLength(1)
  expect(() => prepareReport(project, [s])).toThrow(/Updating/)
  expect(() => prepareReport(project, [s, { ...s, hash: 'stale' }])).toThrow(/Updating/)
  expect(() => prepareReport(project, [s, { ...s, recipe: { ...s.recipe, prec: 8 } }])).toThrow(/Updating/)
})

it('bounds the category preview only, retaining all categories in the export', async () => {
  const bytes = new TextEncoder().encode(
    'Tag,Count\n' + Array.from({ length: 103 }, (_, i) => 'Category ' + i + ',1').join('\n'),
  )
  const data = parse(bytes)
  const project = await createProject('tags.csv', bytes, data)
  const recipe = { ...project.recipe, view: 'Categories' as const, cat: 0 }
  project.report.items = [pairOfItems(recipe)[1]]
  const s = await analyze(data, recipe, project.hash)
  const preview = prepareReport(project, [s], data.rows.length, true)
  expect(preview.blocks[0].table?.caption).toContain('60 of 103')
  expect(preview.blocks[0].table?.rows).toHaveLength(60)
  expect(prepareReport(project, [s]).blocks[0].table?.rows).toHaveLength(103)
})
