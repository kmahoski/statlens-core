import { useState, useEffect, useRef, useMemo } from 'react'
import {
  ArrowRight,
  Maximize2,
  Download,
  Table2,
  Hash,
  ChevronDown,
  SlidersHorizontal,
  Info,
  FileDown,
  Image as ImageIcon,
  FileSpreadsheet,
  ChevronRight,
  ChartBar,
} from 'lucide-react'
import { normalize, type Recipe, analysisTitle, chartName } from './model'
import { chartTable, fmt, summaryTable, type Snapshot } from './analysis'
import { plot } from './plot'
import { Modal, CheckBox, Sheet } from './ui'
import { download } from './download'

type Props = { s: Snapshot; change: (p: Partial<Recipe>) => void; dark: boolean }
function Drawing({ s, dark, large = false }: { s: Snapshot; dark: boolean; large?: boolean }) {
  const frame = useRef<HTMLDivElement>(null)
  const [dim, size] = useState([600, 340])
  const [tip, set] = useState<{ x: number; y: number; label: string } | null>(null)
  useEffect(() => {
    const ro = new ResizeObserver(([{ contentRect: r }]) => {
      if (r.width > 100 && r.height > 100) size([Math.floor(r.width), Math.floor(r.height)])
    })
    ro.observe(frame.current!)
    return () => ro.disconnect()
  }, [])
  const html = useMemo(() => ({ __html: plot(s, dim[0], dim[1], dark, false) }), [dim, s, dark])
  return (
    <div
      className={'drawing' + (large ? ' large' : '')}
      ref={frame}
      onPointerMove={(e) => {
        const label = (e.target as Element).getAttribute('data-tip')
        if (!label) {
          set(null)
          return
        }
        const box = frame.current!.getBoundingClientRect()
        set({
          label,
          x: Math.max(90, Math.min(box.width - 90, e.clientX - box.left)),
          y: Math.max(0, e.clientY - box.top - 50),
        })
      }}
      onPointerLeave={() => set(null)}
    >
      <div dangerouslySetInnerHTML={html} />
      {tip && (
        <div className="tip" style={{ left: tip.x, top: tip.y }}>
          {tip.label}
        </div>
      )}
    </div>
  )
}
function Variable({
  r,
  field,
  change,
}: {
  r: Recipe
  field: 'x' | 'y' | 'cat' | 'by'
  change: Props['change']
}) {
  const choices = r.columns
    .map((c, i) => ({ ...c, i }))
    .filter((c) =>
      field === 'by'
        ? ['boolean', 'categorical'].includes(c.kind)
        : field === 'cat'
          ? c.kind !== 'numeric'
          : c.kind === 'numeric',
    )
  const which =
    field === 'y'
      ? 'Y variable'
      : field === 'by'
        ? 'Group by'
        : field === 'x' && r.view === 'Relationship'
          ? 'X variable'
          : 'Variable'
  return (
    <label className="variable" title={which}>
      {field === 'by' || field === 'cat' ? <ChartBar /> : <Hash />}
      <span>{r.columns[r[field]]?.name}</span>
      <ChevronDown size={16} />
      <select
        aria-label={which}
        value={r[field]}
        onChange={(e) => {
          const next = +e.target.value
          const swap =
            field === 'y' && next === r.x ? { x: r.y } : field === 'x' && next === r.y ? { y: r.x } : {}
          change(normalize({ ...r, [field]: next, ...swap }))
        }}
      >
        {choices.map((c) => (
          <option value={c.i} key={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  )
}
function Summary({ s, more, settings }: { s: Snapshot; more: () => void; settings: () => void }) {
  const { recipe: r, stats: n, counts: c, freq: q } = s
  const f = (v: number | null) => fmt(v, r.prec)
  const rows: (string | number)[][] =
    r.view === 'Categories'
      ? [
          ['Valid', c.valid],
          ['Distinct categories', q.distinct],
          ['Mode', q.modes.length ? q.modes.join(', ') : 'No repeated values'],
          ['Mode frequency', q.modes.length ? q.modeFrequency : '—'],
          ['Missing', c.missing],
          ['Invalid', c.invalid],
        ]
      : r.view === 'Relationship'
        ? [
            ['Complete pairs', c.valid],
            ['Pearson r', s.correlation.r === null ? '—' : fmt(s.correlation.r, Math.max(3, r.prec))],
            ['Missing', c.missing],
            ['Invalid', c.invalid],
            ['Excluded', c.excluded],
          ]
        : [
            ['Valid count', c.valid.toLocaleString('en-US')],
            ['Mean', f(n.mean)],
            ['Median', f(n.median)],
            ['Sample std. dev.', f(n.sampleSD)],
            ['Minimum', f(n.min)],
            ['First quartile', f(n.q1)],
            ['Third quartile', f(n.q3)],
            ['Maximum', f(n.max)],
          ]
  return (
    <aside className="panel summary">
      <header>
        <h2>{r.view === 'Groups' ? 'Overall summary' : 'Summary'}</h2>
        <button
          className="icon-btn"
          aria-label="Statistics settings"
          title="Statistics settings"
          onClick={settings}
        >
          <SlidersHorizontal />
        </button>
      </header>
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt title={k === 'Sample std. dev.' ? 'Sample standard deviation (n − 1)' : undefined}>{k}</dt>
            <dd title={String(v)}>{v}</dd>
          </div>
        ))}
      </dl>
      {r.view === 'Relationship' && (
        <p className="hint">
          {s.correlation.reason || 'Pearson r uses complete pairs. Correlation does not imply causation.'}
        </p>
      )}
      <button className="all-link" onClick={more}>
        {r.view === 'Distribution' ? 'View all statistics' : 'View full table'}
        <ArrowRight />
      </button>
    </aside>
  )
}
function StatsSettings({ r, change, close }: { r: Recipe; change: Props['change']; close: () => void }) {
  const [v, set] = useState(r.percentiles.map((p) => Number((p * 100).toPrecision(12))).join(', '))
  const [prec, setPrec] = useState(r.prec)
  const list = v.trim() ? v.split(',').map((x) => (x.trim() ? Number(x) / 100 : NaN)) : []
  const valid = list.length <= 20 && list.every((x) => x >= 0 && x <= 1)
  return (
    <Modal title="Statistics settings" close={close}>
      <label className="field">
        Decimal places
        <select value={prec} onChange={(e) => setPrec(+e.target.value)}>
          {Array.from({ length: 9 }, (_, i) => (
            <option key={i}>{i}</option>
          ))}
        </select>
      </label>
      <label className="field">
        Additional percentiles (%)
        <input value={v} onChange={(e) => set(e.target.value)} />
      </label>
      <p className="hint">
        Separate up to 20 values from 0 to 100 with commas. Results appear in the full statistics table.
        Display rounding never changes calculations.
      </p>
      {!valid && <p role="alert">Check the percentile values.</p>}
      <footer>
        <button className="btn" onClick={close}>
          Cancel
        </button>
        <button
          className="btn primary"
          disabled={!valid}
          onClick={() => {
            change({ prec, percentiles: list })
            close()
          }}
        >
          Apply settings
        </button>
      </footer>
    </Modal>
  )
}
function Export({ s, close }: { s: Snapshot; close: () => void }) {
  const [safe, setSafe] = useState(true),
    [busy, setBusy] = useState(false),
    [error, fail] = useState('')
  async function run(kind: 'png' | 'pdf' | 'csv') {
    setBusy(true)
    try {
      const e = await import('./exports')
      const blob =
        kind === 'csv'
          ? e.csv(summaryTable(s), safe)
          : kind === 'pdf'
            ? await e.chartPDF(plot(s))
            : await e.chartPNG(plot(s))
      download(blob, analysisTitle(s.recipe).slice(0, 100) + '.' + kind)
      close()
    } catch (err) {
      fail((err as Error).message)
      setBusy(false)
    }
  }
  return (
    <Modal title="Export analysis" close={close}>
      <div className="action-list">
        <button disabled={busy || !s.counts.valid} onClick={() => run('png')}>
          <ImageIcon />
          Chart as PNG <small>3,200 px</small>
        </button>
        <button disabled={busy || !s.counts.valid} onClick={() => run('pdf')}>
          <FileDown />
          Chart as PDF
        </button>
        <button disabled={busy} onClick={() => run('csv')}>
          <FileSpreadsheet />
          Summary table as CSV
        </button>
      </div>
      <CheckBox checked={safe} onChange={setSafe}>
        Spreadsheet-safe CSV
      </CheckBox>
      <p className="hint">
        Adds a leading apostrophe to text that might be interpreted as a formula. Numbers retain full
        precision.
      </p>
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Preparing export…</p>}
    </Modal>
  )
}
export function Chart({ s, change, dark }: Props) {
  const r = s.recipe,
    n = s.stats,
    h = n.histogram
  const dist = r.view === 'Distribution',
    hist = dist && r.chart === 'Histogram',
    cat = r.view === 'Categories',
    groups = r.view === 'Groups'
  const [modal, set] = useState('')
  const close = () => set('')
  const [bins, setBins] = useState(r.bins || h.counts.length || 1)
  const stats = () => set('summary')
  const showMethods = () => {
    if (hist)
      return (
        h.method +
        ' · ' +
        h.counts.length +
        ' bins. Each bin includes its lower edge. Only the final bin includes its upper edge.'
      )
    if (cat)
      return 'Percent of valid excludes missing and invalid entries. Percent of considered includes them in the denominator.'
    if (groups || (r.chart === 'Box plot' && dist))
      return 'Whiskers end at the outermost observations inside the 1.5 × IQR fences. Missing group labels are retained separately.'
    return dist
      ? 'The empirical distribution steps up at each distinct value by the share of observations equal to it.'
      : 'Pearson correlation is computed from all complete numeric pairs. Pairs with an invalid value are counted as invalid before missing values are counted.'
  }
  if (s.error && !(dist && r.x >= 0) && !(groups && r.x >= 0 && r.by >= 0))
    return (
      <div className="empty panel">
        <Info />
        <h2>{s.error}</h2>
        <p>Review column types in the data table or choose another analysis.</p>
      </div>
    )
  return (
    <>
      <div className="chart-layout">
        <section className="panel chart-panel">
          <div className="chart-tools">
            <Variable r={r} field={cat ? 'cat' : 'x'} change={change} />
            {groups && (
              <>
                <span>by</span>
                <Variable r={r} field="by" change={change} />
              </>
            )}
            {r.view === 'Relationship' && (
              <>
                <span>vs.</span>
                <Variable r={r} field="y" change={change} />
              </>
            )}
            {!dist && <div className="spacer" />}
            {dist && (
              <div className="segments" aria-label="Chart type">
                {(['Histogram', 'Box plot', 'ECDF'] as const).map((t) => (
                  <button aria-pressed={r.chart === t} key={t} onClick={() => change({ chart: t })}>
                    {t}
                  </button>
                ))}
              </div>
            )}
          </div>
          {s.error || !s.counts.valid ? (
            <div className="empty">
              <Info />
              <h2>{s.error || 'No valid observations'}</h2>
              <p>Review the active filters and column types.</p>
            </div>
          ) : (
            <>
              <div className="chart-key">
                {dist && r.chart !== 'Box plot' ? (
                  <>
                    <button aria-pressed={r.mean} onClick={() => change({ mean: !r.mean })}>
                      <i />
                      Mean <b>{fmt(n.mean, r.prec)}</b>
                    </button>
                    <button aria-pressed={r.median} onClick={() => change({ median: !r.median })}>
                      <i />
                      Median <b>{fmt(n.median, r.prec)}</b>
                    </button>
                  </>
                ) : (
                  <span>
                    {chartName(r)} · {s.counts.valid.toLocaleString('en-US')}{' '}
                    {r.view === 'Relationship' ? 'complete pairs' : 'valid observations'}
                  </span>
                )}
              </div>
              <Drawing s={s} dark={dark} />
            </>
          )}
          <footer className="chart-footer">
            {hist && n.count > 0 ? (
              <button
                className="bins"
                onClick={() => {
                  setBins(h.counts.length)
                  set('bins')
                }}
              >
                <SlidersHorizontal />
                Bins <strong>{r.bins === null ? 'Auto (' + h.counts.length + ')' : h.counts.length}</strong>
                <ChevronDown />
              </button>
            ) : (
              <button className="bins" onClick={() => set('methods')}>
                <Info />
                Method
              </button>
            )}
            <span className="spacer" />
            <button
              className="icon-btn"
              title="View chart data"
              aria-label="View chart data"
              onClick={() => set('data')}
              disabled={!!s.error}
            >
              <Table2 />
            </button>
            <button
              className="icon-btn"
              title="Export analysis"
              aria-label="Export analysis"
              onClick={() => set('export')}
              disabled={!!s.error}
            >
              <Download />
            </button>
            <button
              className="icon-btn"
              title="Expand chart"
              aria-label="Expand chart"
              disabled={!s.counts.valid || !!s.error}
              onClick={() => set('expand')}
            >
              <Maximize2 />
            </button>
          </footer>
        </section>
        <Summary s={s} more={stats} settings={() => set('settings')} />
      </div>
      {s.warnings.length > 0 && (
        <div className="callout">
          {s.warnings.map((w, i) => (
            <div key={i}>{w}</div>
          ))}
        </div>
      )}
      {(cat || groups) && (
        <section className="panel below">
          <h2>{cat ? 'Frequency table' : 'Group statistics'}</h2>
          <Sheet
            prec={r.prec}
            table={
              cat
                ? summaryTable(s)
                : {
                    headers: [
                      'Group',
                      'Valid',
                      'Missing',
                      'Invalid',
                      'Mean',
                      'Median',
                      'Sample SD',
                      'Q1',
                      'Q3',
                    ],
                    rows: s.groups.map((g) => [
                      g.name,
                      g.stats.count,
                      g.missing,
                      g.invalid,
                      g.stats.mean,
                      g.stats.median,
                      g.stats.sampleSD,
                      g.stats.q1,
                      g.stats.q3,
                    ]),
                  }
            }
          />
        </section>
      )}
      <section className="panel detail-card">
        <button onClick={() => set('methods')}>
          <span className="method-icon">
            <Info />
          </span>
          <span>
            <strong>Methods and data quality</strong>
            <small>
              {dist
                ? (hist ? h.method + ' binning' : 'Type 7 quartiles') +
                  ' · ' +
                  n.outliers.length +
                  ' potential outlier' +
                  (n.outliers.length === 1 ? '' : 's') +
                  ' retained'
                : s.counts.considered.toLocaleString('en-US') +
                  ' rows considered · ' +
                  s.counts.excluded +
                  ' excluded'}
            </small>
          </span>
          <ChevronRight />
        </button>
      </section>
      {modal === 'methods' && (
        <Modal title="Methods and data quality" close={close}>
          <h3>{chartName(r)}</h3>
          <p>{showMethods()}</p>
          <h3>Observation counts</h3>
          <p>
            {s.counts.source} source rows, {s.counts.excluded} excluded by filters or selection,{' '}
            {s.counts.considered} considered. {s.counts.valid} valid, {s.counts.missing} missing and{' '}
            {s.counts.invalid} invalid.
          </p>
          <p>
            Empty fields{r.missing.length ? ' and ' + r.missing.join(', ') : ''} are missing. Invalid and
            missing observations are excluded for the selected variables only.
          </p>
          {(dist || groups) && (
            <>
              <h3>Estimators and potential outliers</h3>
              <p>
                Sample variance uses n − 1. Population variance uses n. Quantiles use type 7 linear
                interpolation between adjacent ranked observations. Median absolute deviation is unscaled.
              </p>
              <p>
                Values beyond 1.5 × IQR from either quartile are flagged and retained.{' '}
                {n.count > 0
                  ? 'Overall fences are ' +
                    fmt(n.lowerFence, r.prec) +
                    ' and ' +
                    fmt(n.upperFence, r.prec) +
                    '.'
                  : ''}
              </p>
              {!!n.outliers.length && (
                <p>
                  Flagged values{n.outliers.length > 50 ? ' (first 50)' : ''} ·{' '}
                  {n.outliers.slice(0, 50).join(', ')}
                </p>
              )}
            </>
          )}
          <h3>Snapshot</h3>
          <p className="hint">
            {s.engine}
            <br />
            {s.id}
          </p>
        </Modal>
      )}
      {modal === 'summary' && (
        <Modal title={cat ? 'Frequency table' : 'All statistics'} close={close} wide>
          <p className="hint">
            {analysisTitle(r)} · {s.counts.considered} rows considered
          </p>
          <Sheet table={summaryTable(s)} prec={r.prec} />
        </Modal>
      )}
      {modal === 'data' && (
        <Modal title="Chart data" close={close} wide>
          <p className="hint">{showMethods()}</p>
          <Sheet table={chartTable(s)} raw />
        </Modal>
      )}
      {modal === 'expand' && (
        <Modal title={analysisTitle(r)} close={close} wide>
          <Drawing s={s} dark={dark} large />
        </Modal>
      )}
      {modal === 'settings' && <StatsSettings r={r} change={change} close={close} />}
      {modal === 'export' && <Export s={s} close={close} />}
      {modal === 'bins' && (
        <Modal title="Histogram bins" close={close}>
          <p>
            Automatic binning uses the Freedman–Diaconis rule with a Sturges fallback. Constant values share a
            single bin. The limit is 100 bins.
          </p>
          <label className="field">
            Manual bin count
            <input
              type="number"
              min={1}
              max={100}
              value={bins || ''}
              onChange={(e) => setBins(+e.target.value)}
            />
          </label>
          <input
            className="slider"
            aria-label="Adjust bins"
            type="range"
            min={1}
            max={100}
            value={bins}
            onChange={(e) => setBins(+e.target.value)}
          />
          <footer>
            <button
              className="btn"
              onClick={() => {
                change({ bins: null })
                close()
              }}
            >
              Use automatic
            </button>
            <button
              className="btn primary"
              disabled={bins < 1 || bins > 100 || !Number.isInteger(bins)}
              onClick={() => {
                change({ bins })
                close()
              }}
            >
              Apply bins
            </button>
          </footer>
        </Modal>
      )}
    </>
  )
}
