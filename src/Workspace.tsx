'use client'
import { useEffect, useState, useRef } from 'react'
import {
  PanelLeft,
  ChartScatter,
  ChartBar,
  ChartColumn,
  Columns3,
  Table2,
  LayoutGrid,
  FileText,
  Bookmark,
  FolderOpen,
  BookOpen,
  Moon,
  Sun,
  ChevronDown,
  Filter,
  Plus,
  Upload,
  ClipboardPaste,
  CircleHelp,
  MoreHorizontal,
  Trash2,
  Pencil,
  Copy,
  ArrowRight,
  Undo2,
  Download,
  History,
  Layers,
  Check,
  X,
  FileInput,
  FlaskConical,
  Coffee,
  GraduationCap,
  Folder,
  HardDrive,
  Save,
} from 'lucide-react'
import { useProject, useSnapshots } from './useProject'
import {
  analysisTitle,
  canonical,
  normalize,
  pairOfItems,
  uid,
  type Recipe,
  type View,
  type Project,
  type Lens,
} from './model'
import { examples } from './samples'
import { Chart } from './Chart'
import { DataViews } from './DataViews'
import { ReportBuilder } from './ReportBuilder'
import { ImportDialog } from './ImportDialog'
import { Modal, Prompt, CheckBox } from './ui'
import { Filters } from './Filters'
import { download } from './download'

const nav = [
  ['Overview', LayoutGrid],
  ['Data table', Table2],
  ['Distribution', ChartColumn],
  ['Categories', ChartBar],
  ['Groups', Columns3],
  ['Relationship', ChartScatter],
  ['Report', FileText],
] as const
const count = (n: number) => n.toLocaleString('en-US')
function withNoCache(recipe: Recipe) {
  const next = { ...recipe }
  delete next.binEdges
  return next
}
function same(a: Recipe, b: Recipe) {
  return canonical(withNoCache(a)) === canonical(withNoCache(b))
}

export default function Workspace() {
  const [toast, notify] = useState('')
  const [dark, setDark] = useState(false),
    [drawer, setDrawer] = useState(false)
  const [panel, setPanel] = useState(''),
    [report, setReport] = useState(false)
  const [problem, setProblem] = useState('')
  const [lens, select] = useState<Lens>()
  const [target, setTarget] = useState('')
  const [drop, dropped] = useState<File>()
  const [drag, setDrag] = useState(false)
  const [undo, history] = useState<Recipe[]>([])
  const [offline, ready] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const store = useProject(notify)
  const { doc, update } = store
  const job = useSnapshots(doc, report)
  const snapshot = job.results?.[0]
  const [addition, choose] = useState({ chart: true, table: true })
  const [active, setActive] = useState('')
  function close() {
    setPanel('')
    dropped(undefined)
    setProblem('')
  }
  function show(id: string) {
    setProblem('')
    setDrawer(false)
    setPanel(id)
  }
  function theme(value: boolean) {
    document.documentElement.dataset.theme = value ? 'dark' : 'light'
    setDark(value)
  }
  useEffect(() => {
    let prefer = matchMedia('(prefers-color-scheme: dark)').matches
    try {
      const t = localStorage.getItem('statlens.theme')
      if (t) prefer = t === 'dark'
    } catch {}
    theme(prefer)
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js')
        .then(() => navigator.serviceWorker.ready)
        .then(() => ready(true))
        .catch(() => ready(false))
    }
  }, [])
  useEffect(() => {
    if (!toast) return
    const handle = setTimeout(() => notify(''), 4200)
    return () => clearTimeout(handle)
  }, [toast])
  useEffect(() => {
    function keyboard(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setDrawer(false)
        return
      }
      if (!doc || panel || document.querySelector('dialog[open]') || !(e.ctrlKey || e.metaKey)) return
      const action = ({ o: 'library', i: 'file', s: 'save', p: 'report' } as Record<string, string>)[
        e.key.toLowerCase()
      ]
      if (!action) return
      e.preventDefault()
      if (action === 'report') setReport(true)
      else show(action)
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [panel, doc])
  useEffect(() => {
    if (!doc || !job.results) return
    const { project: p } = doc
    const map = new Map<string, number[]>()
    for (const s of job.results)
      if (s.recipe.view === 'Distribution' && s.stats.histogram.edges.length)
        map.set(canonical(withNoCache(s.recipe)), s.stats.histogram.edges)
    if (!map.size) return
    let dirty = false
    function cache(r: Recipe) {
      if (r.binEdges || r.view !== 'Distribution') return r
      const edges = map.get(canonical(r))
      if (!edges) return r
      dirty = true
      return { ...r, binEdges: edges }
    }
    const items = p.report.items.map((i) => (i.recipe ? { ...i, recipe: cache(i.recipe) } : i))
    const lenses = p.lenses.map((l) => ({ ...l, recipe: cache(l.recipe) }))
    if (dirty) update({ ...p, lenses, report: { ...p.report, items } })
  }, [job.results])
  if (!doc)
    return (
      <div className="splash">
        <img src="/statlens.svg" alt="" />
        Opening StatLens Core…
      </div>
    )
  const { project: p, data } = doc,
    r = p.recipe
  const view = report ? 'Report' : r.view
  const tableView = r.view === 'Overview' || r.view === 'Data table'
  const current = p.lenses.find((l) => l.id === active)
  const c = snapshot?.counts
  const savedRecipe = (): Recipe =>
    snapshot && !report && r.view === 'Distribution' && snapshot.stats.count
      ? { ...r, binEdges: snapshot.stats.histogram.edges }
      : r
  function patch(patch: Partial<Project>) {
    update({ ...p, ...patch })
  }
  function change(next: Partial<Recipe>, remember = true) {
    if (remember) history((old) => [...old.slice(-24), r])
    patch({ recipe: normalize(withNoCache({ ...r, ...next })) })
    setReport(false)
  }
  function navigate(v: View | 'Report') {
    setDrawer(false)
    close()
    if (v === 'Report') setReport(true)
    else {
      if (v !== r.view) change({ view: v }, false)
      setReport(false)
    }
    window.scrollTo(0, 0)
  }
  function restore(l: Lens) {
    select(l)
    setActive(l.id)
    history((old) => [...old.slice(-24), r])
    patch({ recipe: l.recipe })
    setReport(false)
    setDrawer(false)
    close()
  }
  function editLens(l: Lens) {
    select(l)
    show('edit')
  }
  function adjustLens(next: Lens) {
    patch({ lenses: p.lenses.map((l) => (l.id === next.id ? next : l)) })
    close()
  }
  async function action(fn: () => Promise<unknown>, reset = false) {
    try {
      await fn()
      close()
      if (reset) {
        setReport(false)
        setActive('')
        history([])
        window.scrollTo(0, 0)
      }
    } catch (e) {
      setProblem((e as Error).message)
      if (!panel || panel === 'file' || panel === 'paste') showError((e as Error).message)
    }
  }
  function showError(t: string) {
    setPanel('error')
    setProblem(t)
  }
  function accept(file: File) {
    if (/\.statlens$/i.test(file.name)) action(() => store.projectFile(file), true)
    else {
      dropped(file)
      show('file')
    }
  }
  function addToReport() {
    const chosen = pairOfItems(savedRecipe()).filter((i) =>
      i.type === 'chart' ? addition.chart : addition.table,
    )
    const items = p.report.items.map((item) => ({ ...item }))
    for (const b of chosen) {
      const exists = items.find((i) => i.type === b.type && i.recipe && same(i.recipe, b.recipe!))
      if (exists) {
        exists.include = true
        exists.recipe = b.recipe
        continue
      }
      const pos = items.findIndex((i) => i.type === 'methods')
      items.splice(pos < 0 ? items.length : pos, 0, b)
    }
    if (items.length > 200) {
      setProblem('This report already has 200 blocks. Remove an item first.')
      return
    }
    patch({ report: { ...p.report, items } })
    close()
    navigate('Report')
  }
  const status = store.failure ? 'Check storage' : store.saving ? 'Saving…' : 'Saved locally'
  const counts = tableView ? (
    <>
      {count(data.rows.length)} rows <i /> {data.columns.length} columns{' '}
      {c && c.excluded > 0 && (
        <>
          {' '}
          <i /> {count(c.excluded)} excluded
        </>
      )}
    </>
  ) : c && !snapshot?.error ? (
    <>
      <span>{count(c.source)} rows</span>
      <i />
      <span>
        {count(c.valid)} {r.view === 'Relationship' ? 'complete pairs' : 'valid'}
      </span>
      <i />
      <span>{count(c.missing)} missing</span>
      <i />
      <span>{count(c.invalid)} invalid</span>
      {c.excluded > 0 && (
        <>
          <i />
          <span>{count(c.excluded)} excluded</span>
        </>
      )}
    </>
  ) : (
    <span>{count(data.rows.length)} rows</span>
  )
  const layers = store.library.find((x) => x.id === target)
  return (
    <div
      className="shell"
      onDragOver={(e) => {
        if (!panel && e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDrag(true)
        }
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) setDrag(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDrag(false)
        if (!panel && e.dataTransfer.files[0]) accept(e.dataTransfer.files[0])
      }}
    >
      <header className="topbar">
        <button
          className="icon-btn mobile-menu"
          aria-label="Toggle navigation"
          aria-expanded={drawer}
          onClick={() => setDrawer(!drawer)}
        >
          <PanelLeft />
        </button>
        <button className="brand" onClick={() => show('library')} title="Project library">
          <img src="/statlens.svg" alt="" />
          <span>StatLens <strong>Core</strong></span>
        </button>
        <div className="project-group">
          <button
            className="project-switch"
            onClick={() => {
              store.reloadLibrary().catch(() => {})
              show('library')
            }}
            aria-label={'Project library, ' + p.name}
          >
            <Folder />
            <span>{p.name}</span>
            <ChevronDown />
          </button>
          {p.sample >= 0 && (
            <button
              className="sample-badge"
              title="About this synthetic dataset"
              onClick={() => show('examples')}
            >
              Synthetic
            </button>
          )}
        </div>
        <span className="spacer" />
        <button className="save-status" aria-label={status} onClick={() => show('library')} title={status}>
          <HardDrive />
          <span>{status}</span>
        </button>
        <div className="header-tools">
          <button
            className="icon-btn"
            aria-label={dark ? 'Use light theme' : 'Use dark theme'}
            title={dark ? 'Use light theme' : 'Use dark theme'}
            onClick={() => {
              theme(!dark)
              try {
                localStorage.setItem('statlens.theme', dark ? 'light' : 'dark')
              } catch {}
            }}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
          <button
            className="icon-btn help"
            aria-label="Help and shortcuts"
            title="Help and shortcuts"
            onClick={() => show('help')}
          >
            <CircleHelp />
          </button>
        </div>
        <button aria-label="Import data" className="btn import-button" onClick={() => show('file')}>
          <Upload />
          <span>Import data</span>
        </button>
      </header>
      {drawer && <button className="scrim" aria-label="Close navigation" onClick={() => setDrawer(false)} />}
      <aside className={'rail ' + (drawer ? 'open' : '')}>
        <nav aria-label="Workspace">
          <h2 className="eyebrow">Workspace</h2>
          {nav.map(([v, Icon]) => (
            <button
              key={v}
              className="nav-row"
              aria-current={v === view ? 'page' : undefined}
              onClick={() => navigate(v)}
            >
              <Icon />
              {v}
            </button>
          ))}
        </nav>
        <div className="lens-block">
          <div className="lens-heading">
            <h2 className="eyebrow">Saved lenses</h2>
            <button
              className="icon-btn"
              title="Save new lens"
              aria-label="Save new lens"
              onClick={() => show('save')}
            >
              <Plus />
            </button>
          </div>
          {p.lenses.map((l) => (
            <div
              className={'lens-row' + (l.id === active && !report && same(l.recipe, r) ? ' chosen' : '')}
              key={l.id}
            >
              <button className="lens-btn" onClick={() => restore(l)} title={l.name}>
                <Bookmark />
                <span>{l.name}</span>
              </button>
              <button className="icon-btn" onClick={() => editLens(l)} aria-label={'Edit ' + l.name}>
                <MoreHorizontal />
              </button>
            </div>
          ))}
          {!p.lenses.length && (
            <p className="no-lenses">Save an analysis to revisit its variables and filters.</p>
          )}
        </div>
        <div className="rail-bottom">
          <button className="nav-row" onClick={() => show('examples')}>
            <BookOpen />
            Open example
          </button>
          <button className="nav-row" onClick={() => show('paste')}>
            <ClipboardPaste />
            Paste data
          </button>
          <button className="nav-row" onClick={() => show('library')}>
            <FolderOpen />
            Projects
          </button>
          <button className="nav-row mobile-help" onClick={() => show('help')}>
            <CircleHelp />
            Help and shortcuts
          </button>
        </div>
      </aside>
      <main>
        <div className="content">
          {store.failure && (
            <div className="callout danger" role="alert">
              {store.failure}
              <div className="row">
                {store.restoreId ? (
                  <button
                    className="text-button"
                    onClick={() => action(() => store.open(store.restoreId, true), true)}
                  >
                    Recover previous save
                  </button>
                ) : (
                  <>
                    <button className="text-button" onClick={store.retry}>
                      Retry save
                    </button>
                    <button className="text-button" onClick={() => show('copyProject')}>
                      Save as copy
                    </button>
                    <button className="text-button" onClick={() => action(store.exportProject)}>
                      Export project
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
          {!report && (
            <div className="page-head">
              <div>
                <h1>{r.view}</h1>
                <div className="counts">{counts}</div>
              </div>
              <div className="page-actions">
                {undo.length > 0 && (
                  <button
                    className="icon-btn"
                    aria-label="Undo change"
                    title="Undo change"
                    onClick={() => {
                      patch({ recipe: { ...undo[undo.length - 1], view: r.view } })
                      history(undo.slice(0, -1))
                    }}
                  >
                    <Undo2 />
                  </button>
                )}
                <button
                  className={'btn' + (r.filters.length ? ' filtered' : '')}
                  onClick={() => show('filters')}
                >
                  <Filter />
                  Filters{r.filters.length ? ' (' + r.filters.length + ')' : ''}
                </button>
                <button className="btn" onClick={() => show('save')}>
                  <Bookmark />
                  Save lens
                </button>
                {!tableView && (
                  <button
                    className="btn primary"
                    disabled={!snapshot || !c?.valid || !!snapshot.error}
                    onClick={() => show('add')}
                  >
                    <Plus />
                    Add to report
                  </button>
                )}
              </div>
            </div>
          )}
          {r.filters.length > 0 && !report && (
            <div className="filter-tags">
              {r.filters.map((f, i) => (
                <button
                  key={i}
                  title="Remove this condition"
                  onClick={() => change({ filters: r.filters.filter((_, j) => i !== j) })}
                >
                  {r.columns[f.field].name} {f.op} {ranged(f.op) && f.value} <X />
                </button>
              ))}
            </div>
          )}
          {job.error ? (
            <div className="empty panel">
              <p>{job.error}</p>
              <button className="btn" onClick={job.retry}>
                Try again
              </button>
            </div>
          ) : !report && !job.results ? (
            <div className="panel empty loading" role="status">
              <p>Calculating…</p>
              <button className="btn" onClick={job.cancel}>
                Cancel
              </button>
            </div>
          ) : report ? (
            <ReportBuilder
              key={p.id}
              project={p}
              sourceRows={data.rows.length}
              snapshots={job.results ?? []}
              setReport={(report) => patch({ report })}
              notify={notify}
            />
          ) : snapshot && tableView ? (
            <DataViews
              data={data}
              recipe={r}
              indices={snapshot.indices}
              setRecipe={change}
              switchView={navigate}
            />
          ) : snapshot ? (
            <Chart s={snapshot} change={change} dark={dark} />
          ) : null}
        </div>
      </main>
      <input
        type="file"
        accept=".statlens"
        ref={picker}
        hidden
        onChange={(e) => {
          if (e.target.files?.[0]) accept(e.target.files[0])
          e.target.value = ''
        }}
      />
      {(panel === 'file' || panel === 'paste') && (
        <ImportDialog
          mode={panel}
          file={drop}
          onClose={close}
          onImport={(name, bytes, parsed) => action(() => store.imported(name, bytes, parsed), true)}
        />
      )}
      {panel === 'filters' && (
        <Filters
          recipe={r}
          close={close}
          save={(filters) => {
            change({ filters })
            close()
          }}
        />
      )}
      {panel === 'examples' && (
        <Modal title="Open example" close={close}>
          <p className="hint">Each example creates a new local project with synthetic data.</p>
          <div className="action-list">
            {examples.map((ex, i) => {
              const Icon = [GraduationCap, Coffee, FlaskConical][i]
              return (
                <button key={i} onClick={() => action(() => store.sample(i), true)}>
                  <Icon />
                  <span>
                    {ex.name}
                    <small>{ex.note}</small>
                  </span>
                  <ArrowRight />
                </button>
              )
            })}
          </div>
          <p className="hint">
            Deterministically generated with seed 8192, 8193 or 8194, respectively. These examples illustrate
            statistical methods only.
          </p>
        </Modal>
      )}
      {panel === 'save' && (
        <Prompt
          title="Save lens"
          close={close}
          initial={tableView ? r.view : analysisTitle(r)}
          label="Save lens"
          submit={(name) => {
            const l = { id: uid(), name, recipe: savedRecipe() }
            patch({ lenses: [...p.lenses, l] })
            setActive(l.id)
            close()
            notify('Lens saved')
          }}
        >
          <p className="hint">
            Keep the current variables, filters, preparation steps and chart settings together.
          </p>
          {current && (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                adjustLens({ ...current, recipe: savedRecipe() })
                notify('Lens updated')
              }}
            >
              Update “{current.name}” instead
            </button>
          )}
        </Prompt>
      )}
      {panel === 'edit' && lens && (
        <Modal title={lens.name} close={close}>
          <div className="action-list">
            <button onClick={() => restore(lens)}>
              <Layers />
              Open lens
            </button>
            <button onClick={() => show('renameLens')}>
              <Pencil />
              Rename
            </button>
            <button
              onClick={() => {
                patch({ lenses: [...p.lenses, { ...lens, id: uid(), name: lens.name + ' copy' }] })
                close()
              }}
            >
              <Copy />
              Duplicate
            </button>
            <button onClick={() => show('updateLens')}>
              <Save />
              Replace with current analysis
            </button>
            <button className="danger" onClick={() => show('deleteLens')}>
              <Trash2 />
              Delete lens
            </button>
          </div>
        </Modal>
      )}
      {panel === 'renameLens' && lens && (
        <Prompt
          title="Rename lens"
          initial={lens.name}
          close={close}
          submit={(name) => adjustLens({ ...lens, name })}
        />
      )}
      {(panel === 'deleteLens' || panel === 'updateLens') && lens && (
        <Modal title={panel === 'deleteLens' ? 'Delete lens?' : 'Replace lens?'} close={close}>
          <p>
            {panel === 'deleteLens' ? 'Remove' : 'Replace'} “{lens.name}”
            {panel === 'updateLens' ? ' with the current variables, chart and filters' : ''}? Report blocks
            will be preserved.
          </p>
          <footer>
            <button className="btn" onClick={close}>
              Cancel
            </button>
            <button
              className="btn primary"
              onClick={() => {
                if (panel === 'deleteLens') {
                  patch({ lenses: p.lenses.filter((l) => l.id !== lens.id) })
                  close()
                } else adjustLens({ ...lens, recipe: savedRecipe() })
              }}
            >
              {panel === 'deleteLens' ? 'Delete' : 'Replace'}
            </button>
          </footer>
        </Modal>
      )}
      {panel === 'add' && (
        <Modal title="Add to report" close={close}>
          <h3>{analysisTitle(r)}</h3>
          <CheckBox checked={addition.chart} onChange={(chart) => choose({ ...addition, chart })}>
            Chart
          </CheckBox>
          <CheckBox checked={addition.table} onChange={(table) => choose({ ...addition, table })}>
            Summary table
          </CheckBox>
          <p className="hint">
            Keep this analysis with its current filters and settings. Matching blocks are reused in your
            report.
          </p>
          {problem && <p role="alert">{problem}</p>}
          <footer>
            <button className="btn" onClick={close}>
              Cancel
            </button>
            <button
              className="btn primary"
              disabled={!addition.chart && !addition.table}
              onClick={addToReport}
            >
              Add and review
            </button>
          </footer>
        </Modal>
      )}
      {panel === 'library' && (
        <Modal title="Projects" close={close} wide>
          <div className="project-ops">
            <button className="btn" onClick={() => picker.current?.click()}>
              <FileInput />
              Open .statlens
            </button>
            <button className="btn" onClick={() => action(store.exportProject)}>
              <Download />
              Export project
            </button>
            <button className="btn primary" onClick={() => show('file')}>
              <Plus />
              Import data
            </button>
          </div>
          <p className="hint">
            Projects are kept in this browser. Export a portable copy before clearing browser data or moving
            to another device.
          </p>
          {problem && (
            <p className="danger" role="alert">
              {problem}
            </p>
          )}
          <div className="projects">
            {store.library.map((item) => (
              <div key={item.id}>
                <button className="open-project" onClick={() => action(() => store.open(item.id), true)}>
                  <Folder />
                  <span>
                    {item.name}
                    <small>{new Date(item.updated).toLocaleString()}</small>
                  </span>
                  {p.id === item.id && <Check />}
                </button>
                {p.id === item.id && (
                  <>
                    <button
                      className="icon-btn"
                      onClick={() => show('renameProject')}
                      title="Rename project"
                      aria-label="Rename project"
                    >
                      <Pencil />
                    </button>
                    <button
                      className="icon-btn"
                      onClick={() => show('copyProject')}
                      title="Duplicate project"
                      aria-label="Duplicate project"
                    >
                      <Copy />
                    </button>
                  </>
                )}
                {item.rev > 1 && (
                  <button
                    className="icon-btn"
                    title="Recover previous save as a copy"
                    aria-label="Recover previous save"
                    onClick={() => action(() => store.open(item.id, true), true)}
                  >
                    <History />
                  </button>
                )}
                <button
                  className="icon-btn"
                  title="Delete project"
                  aria-label={'Delete ' + item.name}
                  onClick={() => {
                    setTarget(item.id)
                    show('deleteProject')
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
          </div>
          <button className="text-button" onClick={() => download(new Blob([doc.source.slice()]), p.source)}>
            <Download />
            Download original source
          </button>
        </Modal>
      )}
      {panel === 'deleteProject' && layers && (
        <Modal title="Delete project?" close={close}>
          <p>
            Delete “{layers.name}” and its recovery copy from this browser? This includes saved lenses and
            report settings.
          </p>
          {problem && <p role="alert">{problem}</p>}
          <footer>
            <button className="btn" onClick={close}>
              Cancel
            </button>
            <button className="btn danger" onClick={() => action(() => store.remove(target), true)}>
              Delete project
            </button>
          </footer>
        </Modal>
      )}
      {panel === 'copyProject' && (
        <Prompt
          title="Duplicate project"
          initial={p.name + ' copy'}
          close={close}
          submit={(name) => action(() => store.copy(name), true)}
        />
      )}
      {panel === 'renameProject' && (
        <Prompt
          title="Rename project"
          initial={p.name}
          close={close}
          submit={(name) => {
            patch({ name })
            close()
          }}
        />
      )}
      {panel === 'help' && (
        <Modal title="Working with StatLens Core" close={close}>
          <h3>Explore a variable</h3>
          <p>
            Open a sample, drop a CSV or TSV file, or paste a table. Review types in Data table. Click a
            chart’s variable name to switch columns. Select Mean or Median to toggle its line.
          </p>
          <h3>Save and share</h3>
          <p>
            Save a lens to revisit an analysis. Add charts and tables to your report, then export a PDF or
            Markdown bundle. Projects includes a portable copy of your original data and settings.
          </p>
          <h3>Keyboard shortcuts</h3>
          <p>Use Ctrl or ⌘ with O for projects, I for import, S to save a lens and P for reports.</p>
          <h3>Storage and privacy</h3>
          <p>
            Analysis runs locally without an account or uploads. Browser storage can be cleared or evicted.
            Portable files are unencrypted and include the original data.
          </p>
          <p className="hint">
            StatLens Core Web 2.0 · {offline ? 'Ready for offline use' : 'Offline cache not confirmed'}
          </p>
        </Modal>
      )}
      {panel === 'error' && (
        <Modal title="Unable to open project" close={close}>
          <p>{problem}</p>
        </Modal>
      )}
      {drag && (
        <div className="drop">
          <Upload />
          Drop a CSV, TSV or .statlens project
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
          <button aria-label="Dismiss" onClick={() => notify('')}>
            <X />
          </button>
        </div>
      )}
    </div>
  )
}
function ranged(op: string) {
  return !['is missing', 'is invalid', 'is valid'].includes(op)
}
