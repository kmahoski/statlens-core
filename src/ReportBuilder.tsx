'use client'

import { useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChartColumn,
  Check,
  CodeXml,
  Database,
  Download,
  FileText,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Plus,
  StickyNote,
  Table2,
  Trash2,
} from 'lucide-react'
import { type Snapshot } from './analysis'
import { download } from './download'
import { alignRight } from './exportTable'
import type { Report } from './exports'
import { pairOfItems, type Item, type Project, uid } from './model'
import { prepareReport } from './reportModel'
import './report.css'

type Definition = Project['report']
type Props = {
  project: Project
  setReport: (r: Definition) => void
  snapshots: Snapshot[]
  sourceRows?: number
  notify: (message: string) => void
}
const icons = { overview: Database, chart: ChartColumn, table: Table2, methods: BookOpen, note: StickyNote }
const titles = {
  overview: 'Dataset overview',
  chart: 'Chart',
  table: 'Summary table',
  methods: 'Methods and provenance',
  note: 'User note',
}

function Preview({ report }: { report: Report }) {
  const byline = [report.author, report.organization].filter(Boolean).join('   /   ')
  return (
    <article className="rep-paper" aria-label="Report preview" data-paper={report.paper}>
      <div className="rep-masthead">
        <span>
          <img src="/statlens.svg" alt="" width="19" height="19" /> StatLens Core
        </span>
        Analysis report
      </div>
      <h2>{report.title}</h2>
      {byline && <p className="rep-byline">{byline}</p>}
      {report.blocks.map((block, i) => (
        <section key={i} className="rep-section">
          <h3>{block.title}</h3>
          {block.paragraphs?.map((text, k) => (
            <p key={k}>{text}</p>
          ))}
          {block.table && (
            <>
              <div className="scroll rep-table" tabIndex={0} role="region" aria-label={block.title}>
                <table>
                  <thead>
                    <tr>
                      {block.table.headers.map((label, j) => (
                        <th key={j} scope="col" data-right={alignRight(label, j)}>
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.table.rows.map((row, n) => (
                      <tr key={n}>
                        {row.map((v, k) => (
                          <td key={k} data-right={alignRight(block.table!.headers[k], k)}>
                            {v}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {block.table.caption && <p className="rep-caption">{block.table.caption}</p>}
            </>
          )}
          {block.svg && (
            <img
              className="rep-chart"
              alt={block.title}
              src={
                'data:image/svg+xml;charset=utf-8,' +
                encodeURIComponent(block.svg.replace(/[\uD800-\uDFFF]/gu, '�'))
              }
            />
          )}
          {block.caption && <p className="rep-caption">{block.caption}</p>}
        </section>
      ))}
    </article>
  )
}

export function ReportBuilder({ project, snapshots, setReport, notify, sourceRows }: Props) {
  const report = project.report
  const { items } = report
  const [busy, setBusy] = useState<'pdf' | 'markdown' | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [removed, setRemoved] = useState<{ item: Item; index: number }>()
  const preview = useMemo(() => {
    try {
      return { report: prepareReport(project, snapshots, sourceRows, true) }
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'Unable to prepare the report.' }
    }
  }, [project, snapshots, sourceRows])

  function update(patch: Partial<Definition>) {
    setReport({ ...report, ...patch })
  }
  function edit(index: number, patch: Partial<Item>) {
    update({ items: items.map((item, i) => (i === index ? { ...item, ...patch } : item)) })
  }
  function move(index: number, delta: number) {
    const order = [...items]
    order.splice(index + delta, 0, ...order.splice(index, 1))
    update({ items: order })
  }
  function insert(item: Item, index: number) {
    if (items.length >= 200)
      return notify('A report can contain up to 200 blocks. Remove a block before adding another.')
    const order = [...items]
    order.splice(index, 0, item)
    update({ items: order })
    setRemoved(undefined)
  }
  function add(type: Item['type']) {
    const methods = items.findIndex((item) => item.type === 'methods')
    const index = methods >= 0 && type !== 'methods' ? methods : items.length
    const item =
      type === 'chart' || type === 'table'
        ? pairOfItems(project.recipe)[type === 'chart' ? 0 : 1]
        : { id: uid(), type, title: titles[type], include: true }
    insert(item, index)
  }
  function remove(item: Item, index: number) {
    setRemoved({ item, index })
    update({ items: items.filter((_, i) => i !== index) })
  }
  async function save(kind: 'pdf' | 'markdown') {
    setBusy(kind)
    try {
      const renderer = await import('./exports')
      const doc = prepareReport(project, snapshots, sourceRows)
      const blob = await renderer[kind](doc)
      download(blob, doc.title.slice(0, 100) + (kind === 'pdf' ? '.pdf' : '.zip'))
      notify(kind === 'pdf' ? 'PDF report ready.' : 'Markdown and companion charts ready in a ZIP file.')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not export this report.')
    } finally {
      setBusy(null)
    }
  }
  const count = items.filter((item) => item.include).length
  const canExport = !busy && !!preview.report && !!count
  const canAddAnalysis = !['Overview', 'Data table'].includes(project.recipe.view)
  return (
    <div className="rep-wrap">
      <header className="rep-top">
        <h1>Report builder</h1>
        <div className="rep-actions">
          <button
            className="btn"
            onClick={() => save('markdown')}
            disabled={!canExport}
            title="Download Markdown and charts as a ZIP archive"
          >
            {busy === 'markdown' ? <LoaderCircle size={16} /> : <CodeXml size={16} />} Markdown
          </button>
          <button className="btn primary" onClick={() => save('pdf')} disabled={!canExport}>
            {busy === 'pdf' ? <LoaderCircle size={16} /> : <Download size={16} />}{' '}
            {busy === 'pdf' ? 'Preparing…' : 'Export PDF'}
          </button>
        </div>
      </header>
      <div className="rep-grid" data-expanded={expanded}>
        {!expanded && (
          <div className="rep-controls">
            <section className="rep-details panel">
              <h2>Report details</h2>
              <label>
                Title
                <input
                  value={report.title}
                  placeholder="Untitled report"
                  onChange={(event) => update({ title: event.target.value })}
                />
              </label>
              <label>
                Author
                <input
                  value={report.author}
                  placeholder="Optional"
                  onChange={(event) => update({ author: event.target.value })}
                />
              </label>
              <label>
                Organization
                <input
                  value={report.organization}
                  placeholder="Optional"
                  onChange={(event) => update({ organization: event.target.value })}
                />
              </label>
            </section>
            <section className="rep-blocks panel">
              <div className="rep-row">
                <h2>Report blocks</h2>
                <span>
                  {count} of {items.length} included
                </span>
              </div>
              <ol className="rep-items">
                {items.map((item, i) => {
                  const Icon = icons[item.type]
                  return (
                    <li key={item.id} data-included={item.include}>
                      <div className="rep-item">
                        <label title={item.title}>
                          <input
                            type="checkbox"
                            checked={item.include}
                            onChange={() => edit(i, { include: !item.include })}
                            aria-label={'Include ' + item.title}
                          />
                          <span className="rep-check">
                            <Check size={13} strokeWidth={3} />
                          </span>
                          <Icon size={16} />
                          <span>{item.title}</span>
                        </label>
                        <div className="rep-arrange">
                          <button
                            type="button"
                            title={'Move ' + item.title + ' up'}
                            disabled={!i}
                            onClick={() => move(i, -1)}
                          >
                            <ArrowUp size={15} />
                          </button>
                          <button
                            type="button"
                            title={'Move ' + item.title + ' down'}
                            disabled={i === items.length - 1}
                            onClick={() => move(i, 1)}
                          >
                            <ArrowDown size={15} />
                          </button>
                          <button
                            type="button"
                            title={'Remove ' + item.title}
                            onClick={() => remove(item, i)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                      {item.type === 'note' && (
                        <textarea
                          aria-label={'User note ' + (i + 1)}
                          rows={3}
                          placeholder="Write a note for your readers…"
                          value={item.note ?? ''}
                          onChange={(event) => edit(i, { note: event.target.value })}
                        />
                      )}
                    </li>
                  )
                })}
              </ol>
              {removed && (
                <div className="rep-undo" role="status">
                  Block removed <button onClick={() => insert(removed.item, removed.index)}>Undo</button>
                </div>
              )}
              <div className="rep-add">
                <button className="btn" onClick={() => add('note')}>
                  <Plus size={15} /> Add note
                </button>
                <select
                  aria-label="Add block"
                  value=""
                  onChange={(event) => add(event.target.value as Item['type'])}
                >
                  <option value="" disabled>
                    Add block
                  </option>
                  <option value="overview">Dataset overview</option>
                  {canAddAnalysis && <option value="chart">Current chart</option>}
                  {canAddAnalysis && <option value="table">Current summary</option>}
                  <option value="methods">Methods and provenance</option>
                </select>
              </div>
              <p>Add charts and tables from an analysis with “Add to report”.</p>
            </section>
          </div>
        )}
        <div className="rep-reader">
          <div className="rep-toolbar">
            <span>
              <FileText size={16} /> Preview
            </span>
            <select
              aria-label="Paper size"
              value={report.paper}
              onChange={(event) => update({ paper: event.target.value as Definition['paper'] })}
            >
              <option value="A4">A4</option>
              <option value="Letter">US Letter</option>
            </select>
            <button
              className="icon-btn"
              aria-label={expanded ? 'Show report editor' : 'Expand preview'}
              title={expanded ? 'Show report editor' : 'Expand preview'}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
          </div>
          {!count ? (
            <div className="panel rep-empty">
              <FileText size={24} />
              Include a block to preview your report.
            </div>
          ) : preview.report ? (
            <Preview report={preview.report} />
          ) : (
            <div className="panel rep-empty" role="status">
              {preview.error}
            </div>
          )}
          <p className="rep-hint">
            Continuous preview. The PDF includes page breaks, repeated table headers and page numbers. Some
            scripts use rasterized system fonts in PDF.
          </p>
        </div>
      </div>
    </div>
  )
}
