'use client'

import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Settings2 } from 'lucide-react'
import { cell, type Column, type Kind, type Parsed, type quality } from './import'
import { kinds, normalize, type Recipe, type View } from './model'
import './dataViews.css'

type Props = {
  data: Parsed
  recipe: Recipe
  setRecipe: (r: Recipe) => void
  switchView: (view: View) => void
  indices: number[]
}
const labels: Record<Kind, string> = {
  numeric: 'Numeric',
  categorical: 'Categorical',
  boolean: 'Boolean',
  date: 'Date/time',
  identifier: 'Identifier',
  text: 'Free text',
}
const number = new Intl.NumberFormat('en-US').format

export function DataViews(props: Props) {
  return props.recipe.view === 'Overview' ? <Overview {...props} /> : <Rows {...props} />
}

type Counts = ReturnType<typeof quality>[]
function Overview({ recipe, setRecipe, data, indices, switchView }: Props) {
  const request = useMemo(
    () => ({
      data: { ...data, settings: { ...data.settings, missing: recipe.missing }, columns: recipe.columns },
      indices,
    }),
    [data, recipe, indices],
  )
  const [result, setResult] = useState<{ request: typeof request; counts?: Counts }>()
  useEffect(() => {
    const worker = new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e) => setResult({ request, counts: e.data.counts })
    worker.onerror = () => setResult({ request })
    worker.postMessage(request)
    return () => worker.terminate()
  }, [request])
  const counts = result?.request === request ? result.counts : undefined
  const summary = kinds.map((k) => ({
    label: labels[k],
    n: recipe.columns.filter((c) => c.kind === k).length,
  }))
  const { settings } = data
  function inspect(index: number) {
    const numeric = recipe.columns[index].kind === 'numeric'
    const next: Recipe = numeric
      ? { ...recipe, view: 'Distribution', x: index }
      : { ...recipe, view: 'Categories', cat: index }
    setRecipe(normalize(next))
  }
  return (
    <div className="dv-wrap">
      <section className="panel dv-panel">
        <div className="dv-tools">
          <div>
            <h2>Column quality</h2>
            <p>
              {number(indices.length)} considered rows · {number(data.rows.length - indices.length)} excluded
              · {recipe.columns.length} columns
            </p>
          </div>
          <button className="btn" onClick={() => switchView('Data table')}>
            <Settings2 size={15} /> Prepare data
          </button>
        </div>
        <ul className="dv-types">
          {summary
            .filter((item) => item.n)
            .map((item) => (
              <li key={item.label}>
                <b>{item.n}</b> {item.label}
              </li>
            ))}
        </ul>
        {counts ? (
          <div className="scroll dv-scroll" tabIndex={0} role="region" aria-label="Quality by column">
            <table className="dv-table dv-quality">
              <thead>
                <tr>
                  <th>Column</th>
                  <th>Type</th>
                  <th>Valid</th>
                  <th>Missing</th>
                  <th>Invalid</th>
                  <th>Valid share</th>
                </tr>
              </thead>
              <tbody>
                {recipe.columns.map((c, i) => {
                  const { valid, missing, invalid } = counts[i]
                  const pct = indices.length ? (100 * valid) / indices.length : 0
                  return (
                    <tr key={c.id}>
                      <th scope="row">
                        <button
                          className="dv-link"
                          onClick={() => inspect(i)}
                          title={c.kind === 'numeric' ? 'Inspect distribution' : 'Inspect frequencies'}
                        >
                          {c.name}
                          <ArrowRight size={14} />
                        </button>
                      </th>
                      <td>{labels[c.kind]}</td>
                      <td>{number(valid)}</td>
                      <td>{number(missing)}</td>
                      <td>{invalid ? <span className="dv-warning">{number(invalid)}</span> : '0'}</td>
                      <td>
                        <div className="dv-share">
                          <span>
                            <span style={{ width: pct + '%' }} />
                          </span>
                          {indices.length ? pct.toFixed(1) + '%' : '—'}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="dv-note" role="status">
            {result?.request === request
              ? 'Could not calculate quality. Try reloading the project.'
              : 'Checking all considered rows…'}
          </p>
        )}
        <p className="dv-note">
          Select a column to inspect its distribution or frequencies. Missing and invalid entries affect only
          summaries that use that column.
        </p>
      </section>
      <section className="panel dv-panel">
        <div className="dv-tools">
          <div>
            <h2>Import settings</h2>
            <p>
              {settings.encoding.toUpperCase()} · {settings.header ? 'First row as header' : 'No header'} ·{' '}
              {settings.delimiter === 'single'
                ? 'Single column'
                : settings.delimiter === '\t'
                  ? 'Tab delimiter'
                  : 'Delimiter “' + settings.delimiter + '”'}{' '}
              · Decimal “{settings.decimal}” ·{' '}
              {settings.grouping ? 'Grouping “' + settings.grouping + '”' : 'No grouping'} · {settings.date}{' '}
              dates
            </p>
          </div>
        </div>
        {data.warnings.length ? (
          <details className="dv-details" open>
            <summary>Import warnings ({data.warnings.length})</summary>
            <ul>
              {data.warnings.map((warning, i) => (
                <li key={i}>{warning}</li>
              ))}
            </ul>
          </details>
        ) : (
          <p className="dv-note">No warnings at import.</p>
        )}
      </section>
    </div>
  )
}

function Preparation({
  column,
  recipe,
  index,
  setRecipe,
}: Pick<Props, 'recipe' | 'setRecipe'> & { column: Column; index: number }) {
  const [name, setName] = useState(column.name)
  const [kind, setKind] = useState(column.kind)
  const [trim, setTrim] = useState(column.trim)
  const [tokens, setTokens] = useState(recipe.missing.join(', '))
  const duplicate = recipe.columns.some((col, i) => i !== index && col.name === name.trim())
  const changed =
    name.trim() !== column.name ||
    kind !== column.kind ||
    trim !== column.trim ||
    tokens !== recipe.missing.join(', ')
  return (
    <form
      className="dv-prep"
      onSubmit={(e) => {
        e.preventDefault()
        if (!name.trim() || duplicate || !changed) return
        const columns = recipe.columns.slice()
        columns[index] = { ...column, name: name.trim(), trim, kind }
        const missing = tokens
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
        setRecipe(normalize({ ...recipe, columns, missing }))
      }}
    >
      <label>
        Display name
        <input value={name} onChange={(e) => setName(e.target.value)} required />
      </label>
      <label>
        Column type
        <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {kinds.map((k) => (
            <option value={k} key={k}>
              {labels[k]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Missing tokens for all columns
        <input placeholder="Empty fields only" value={tokens} onChange={(e) => setTokens(e.target.value)} />
      </label>
      <label className="dv-check">
        <input type="checkbox" checked={trim} onChange={(e) => setTrim(e.target.checked)} />
        Trim this column
      </label>
      <button className="btn primary" disabled={!changed || !name.trim() || duplicate}>
        Apply changes
      </button>
      <p>
        {duplicate
          ? 'Choose a unique display name.'
          : 'Original header ' +
            (column.original ? '“' + column.original + '”' : 'is blank or absent') +
            '. Separate missing tokens with commas. Matching is case-sensitive.'}
      </p>
    </form>
  )
}

const pageSize = 20
function Rows({ data, recipe, setRecipe, indices }: Props) {
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState('all')
  const [requested, setPage] = useState(0)
  const [index, setIndex] = useState(0)
  const [single, setSingle] = useState(false)
  const [edit, setEdit] = useState(false)
  const field = recipe.columns[index] ? index : 0
  const column = recipe.columns[field]
  const settings = useMemo(() => ({ ...data.settings, missing: recipe.missing }), [data, recipe.missing])
  const excluded = useMemo(() => new Set(recipe.excluded), [recipe.excluded])
  const included = useMemo(() => new Set(indices), [indices])
  const source = useMemo(() => data.rows.map((_, i) => i), [data])
  const results = useMemo(() => {
    const search = query.trim().toLowerCase()
    const rows =
      scope === 'considered' ? indices : scope === 'excluded' ? [...excluded].sort((a, b) => a - b) : source
    if (!search && scope !== 'issues') return rows
    return rows.filter((i) => {
      const row = data.rows[i]
      if (scope === 'issues' && cell(row[field], column, settings) != null) return false
      return !search || row.some((value) => value.toLowerCase().includes(search))
    })
  }, [data, indices, excluded, source, query, scope, column, field, settings])
  const pages = Math.ceil(results.length / pageSize)
  const page = Math.max(0, Math.min(requested, pages - 1))
  const shown = results.slice(page * pageSize, (page + 1) * pageSize)
  const columns = single ? [field] : recipe.columns.map((_, i) => i)
  function toggle(i: number) {
    const next = new Set(excluded)
    if (next.has(i)) next.delete(i)
    else next.add(i)
    setRecipe(normalize({ ...recipe, excluded: [...next].sort((a, b) => a - b) }))
  }
  return (
    <div className="dv-wrap">
      <section className="panel dv-panel">
        <div className="dv-tools">
          <div>
            <h2>Data preparation</h2>
            <p>Source → display names → trim → missing tokens → types → exclusions and filters</p>
          </div>
          <div className="dv-actions">
            <select
              aria-label="Selected column"
              value={field}
              onChange={(e) => {
                setIndex(Number(e.target.value))
                setPage(0)
              }}
            >
              {recipe.columns.map((c, i) => (
                <option key={c.id} value={i}>
                  {c.name}
                </option>
              ))}
            </select>
            <button className="btn" aria-expanded={edit} onClick={() => setEdit(!edit)}>
              <Settings2 size={15} /> {edit ? 'Close settings' : 'Column settings'}
            </button>
          </div>
        </div>
        {edit && (
          <Preparation
            column={column}
            index={field}
            recipe={recipe}
            setRecipe={setRecipe}
            key={JSON.stringify([column, recipe.missing])}
          />
        )}
      </section>
      <section className="panel dv-panel">
        <div className="dv-tools">
          <div>
            <h2>Source records</h2>
            <p>Read-only values · {number(excluded.size)} manually excluded</p>
          </div>
          <div className="dv-actions">
            <input
              type="search"
              aria-label="Search all source columns"
              placeholder="Search all columns…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setPage(0)
              }}
            />
            <select
              aria-label="Rows to show"
              value={scope}
              onChange={(e) => {
                setScope(e.target.value)
                setPage(0)
              }}
            >
              <option value="all">All source rows</option>
              <option value="considered">Considered rows</option>
              <option value="excluded">Manually excluded</option>
              <option value="issues">Issues in {column.name}</option>
            </select>
            <label className="dv-check dv-wide">
              <input type="checkbox" checked={single} onChange={(e) => setSingle(e.target.checked)} />
              One column
            </label>
          </div>
        </div>
        <div className="scroll dv-scroll" tabIndex={0} role="region" aria-label="Source data">
          <table className="dv-table">
            <thead>
              <tr>
                <th>Row</th>
                <th>Exclude</th>
                {columns.map((j) => (
                  <th key={j} className={field === j ? 'dv-chosen' : 'dv-other'}>
                    <button
                      className="dv-link"
                      title="Open column settings"
                      onClick={() => {
                        setEdit(true)
                        setIndex(j)
                      }}
                    >
                      {recipe.columns[j].name}
                    </button>
                    <small>{labels[recipe.columns[j].kind]}</small>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => (
                <tr key={i}>
                  <th scope="row">{number(i + 1)}</th>
                  <td>
                    <label className="dv-check">
                      <input
                        aria-label={'Exclude row ' + (i + 1)}
                        type="checkbox"
                        checked={excluded.has(i)}
                        onChange={() => toggle(i)}
                      />
                      {!included.has(i) && <small>{excluded.has(i) ? 'Excluded' : 'Filtered'}</small>}
                    </label>
                  </td>
                  {columns.map((j) => {
                    const raw = data.rows[i][j]
                    const result = cell(raw, recipe.columns[j], settings)
                    return (
                      <td key={j} className={field === j ? 'dv-raw' : 'dv-raw dv-other'}>
                        {raw.length > 120 ? (
                          <details>
                            <summary>{raw.slice(0, 80)}…</summary>
                            {raw}
                          </details>
                        ) : (
                          raw
                        )}
                        {result === undefined ? (
                          <small className="dv-warning">Invalid</small>
                        ) : result === null ? (
                          <small>Missing</small>
                        ) : String(result) !== raw ? (
                          <small>→ {result}</small>
                        ) : null}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!shown.length && (
          <p className="dv-note">No rows match this view. Check the search and row selection.</p>
        )}
        <div className="dv-tools dv-pager">
          <span aria-live="polite">
            {shown.length
              ? number(page * pageSize + 1) + '–' + number(page * pageSize + shown.length) + ' of '
              : ''}
            {number(results.length)} rows
          </span>
          {excluded.size > 0 && (
            <button className="dv-link" onClick={() => setRecipe(normalize({ ...recipe, excluded: [] }))}>
              Restore all manually excluded rows
            </button>
          )}
          {pages > 1 && (
            <div className="dv-actions">
              <button
                aria-label="Previous page"
                className="icon-btn"
                disabled={!page}
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft size={17} />
              </button>
              <span>
                {number(page + 1)} / {number(pages)}
              </span>
              <button
                aria-label="Next page"
                className="icon-btn"
                disabled={page + 1 >= pages}
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight size={17} />
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
