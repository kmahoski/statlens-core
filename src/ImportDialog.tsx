'use client'

import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, FileUp, X } from 'lucide-react'
import { MAX_BYTES, type Kind, type Parsed, type Settings } from './import'
import type { Preview } from './parse.worker'
import './import.css'

type Props = {
  mode: 'file' | 'paste'
  file?: File
  onClose: () => void
  onImport: (name: string, bytes: Uint8Array, parsed: Parsed) => void
}
type Source = { bytes: Uint8Array; name: string }
const types: Record<Kind, string> = {
  numeric: 'Numeric',
  categorical: 'Categorical',
  boolean: 'Boolean',
  date: 'Date/time',
  identifier: 'Identifier',
  text: 'Free text',
}
const separators: Record<string, string> = {
  ',': 'Comma',
  ';': 'Semicolon',
  '\t': 'Tab',
  '|': 'Vertical bar',
  single: 'Single column',
}
const encodings: Record<string, string> = {
  'utf-8': 'UTF-8',
  'utf-16le': 'UTF-16 LE',
  'utf-16be': 'UTF-16 BE',
  'windows-1252': 'Windows-1252',
}

export function ImportDialog({ mode, file, onClose, onImport }: Props) {
  const modal = useRef<HTMLDialogElement>(null)
  const worker = useRef<Worker | null>(null)
  const [paste, setPaste] = useState('')
  const [source, setSource] = useState<Source>()
  const [review, setReview] = useState<Preview>()
  const [options, setOptions] = useState<Partial<Settings>>({})
  const [tokens, setTokens] = useState('')
  const [kinds, setKinds] = useState<Record<string, Kind>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [accepting, setAccepting] = useState(false)
  const [selected, setSelected] = useState(file)
  const complete = useRef(onImport)
  useEffect(() => {
    complete.current = onImport
  }, [onImport])

  useEffect(() => {
    const dialog = modal.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  useEffect(() => {
    if (!selected) return
    let alive = true
    setError('')
    if (selected.size > MAX_BYTES) {
      setError('Choose a smaller file. The import limit is 48 MiB.')
      return
    }
    setBusy(true)
    selected
      .arrayBuffer()
      .then((buffer) => {
        if (alive) setSource({ name: selected.name, bytes: new Uint8Array(buffer) })
      })
      .catch(() => {
        if (alive) {
          setBusy(false)
          setError('Unable to read the file. Check access permissions or choose another file.')
        }
      })
    return () => {
      alive = false
    }
  }, [selected])

  useEffect(() => {
    if (!source) return
    setBusy(true)
    setError('')
    let current: Worker
    const fail = (message: string) => {
      setBusy(false)
      setAccepting(false)
      setReview(undefined)
      setError(message)
    }
    try {
      current = new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      fail('Unable to start the local parser. Reopen this page in a browser with worker support.')
      return
    }
    worker.current = current
    current.onmessage = ({ data }) => {
      if (worker.current !== current) return
      if (data.error) return fail(data.error)
      if (data.full) {
        setAccepting(false)
        complete.current(source.name, source.bytes, data.full)
      } else {
        setBusy(false)
        setReview(data.preview)
      }
    }
    current.onerror = () => {
      if (worker.current === current) fail('The parser stopped. Try a smaller file or reload the page.')
    }
    const timer = setTimeout(
      () => current.postMessage({ bytes: source.bytes, settings: options, kinds }),
      120,
    )
    return () => {
      clearTimeout(timer)
      current.terminate()
      worker.current = null
    }
  }, [source, options, kinds])

  function change(patch: Partial<Settings>) {
    setBusy(true)
    setOptions((previous) => ({ ...previous, ...patch }))
    if ('delimiter' in patch || 'header' in patch || 'encoding' in patch) setKinds({})
  }
  function back() {
    setSource(undefined)
    setSelected(undefined)
    setOptions({})
    setTokens('')
    setKinds({})
    setReview(undefined)
    setBusy(false)
    setError('')
  }
  function previewPaste() {
    const bytes = new TextEncoder().encode(paste)
    if (bytes.length > MAX_BYTES) return setError('Paste a smaller table. The import limit is 48 MiB.')
    setSource({ bytes, name: 'Pasted data' })
  }
  const s = review?.settings
  const canImport = review && !busy && !accepting && !error
  const title = source ? 'Review import' : mode === 'paste' ? 'Paste data' : 'Import data'

  return (
    <dialog
      ref={modal}
      className="imp-dialog"
      aria-labelledby="imp-title"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className={'imp-shell' + (source ? ' imp-review' : '')}>
        <header className="imp-header">
          <div>
            <h2 id="imp-title">{title}</h2>
            <p>{source?.name || 'Data stays on this device.'}</p>
          </div>
          <button className="imp-close" aria-label="Close import" onClick={onClose}>
            <X size={19} />
          </button>
        </header>
        <div className="imp-body">
          {!source && mode === 'paste' && (
            <label>
              Paste a table or a single column
              <textarea
                autoFocus
                rows={9}
                value={paste}
                onChange={(e) => setPaste(e.target.value)}
                spellCheck={false}
                placeholder={'Time,Group\n18,A\n25,B\n17,A'}
              />
            </label>
          )}
          {!source && mode === 'file' && (
            <label
              className="imp-drop"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                if (e.dataTransfer.files[0]) setSelected(e.dataTransfer.files[0])
              }}
            >
              <FileUp size={28} />
              <strong>Choose a file or drop it here</strong>
              <span>CSV, TSV or delimited text · Up to 48 MiB</span>
              <input
                type="file"
                accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
                aria-label="Choose file"
                onChange={(e) => {
                  setSelected(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </label>
          )}
          {source && (
            <fieldset disabled={accepting} className="imp-fields">
              <label>
                Delimiter
                <select
                  value={options.delimiter ?? ''}
                  onChange={(e) =>
                    change({ delimiter: (e.target.value as Settings['delimiter']) || undefined })
                  }
                >
                  <option value="">Auto{s && ' · ' + separators[s.delimiter]}</option>
                  {Object.entries(separators).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Header
                <select
                  value={String(options.header ?? '')}
                  onChange={(e) => change({ header: e.target.value ? e.target.value === 'true' : undefined })}
                >
                  <option value="">Auto{s && (s.header ? ' · First row' : ' · None')}</option>
                  <option value="true">First row</option>
                  <option value="false">None</option>
                </select>
              </label>
              <label>
                Encoding
                <select
                  value={options.encoding ?? ''}
                  onChange={(e) => change({ encoding: e.target.value || undefined })}
                >
                  <option value="">Auto{s && ' · ' + encodings[s.encoding]}</option>
                  {Object.entries(encodings).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Date format
                <select
                  value={options.date ?? 'ISO'}
                  onChange={(e) => change({ date: e.target.value as Settings['date'] })}
                >
                  <option value="ISO">YYYY-MM-DD</option>
                  <option value="DMY">DD/MM/YYYY</option>
                  <option value="MDY">MM/DD/YYYY</option>
                </select>
              </label>
              <label>
                Decimal
                <select
                  value={options.decimal ?? '.'}
                  onChange={(e) => change({ decimal: e.target.value as Settings['decimal'] })}
                >
                  <option value=".">Point (.)</option>
                  <option value=",">Comma (,)</option>
                </select>
              </label>
              <label>
                Grouping
                <select value={options.grouping ?? ''} onChange={(e) => change({ grouping: e.target.value })}>
                  <option value="">None</option>
                  <option value=",">Comma (,)</option>
                  <option value=".">Point (.)</option>
                  <option value=" ">Space</option>
                </select>
              </label>
              <label className="imp-tokens">
                Missing tokens · comma-separated
                <input
                  value={tokens}
                  placeholder="Empty fields only"
                  onChange={(e) => {
                    setTokens(e.target.value)
                    change({
                      missing: e.target.value
                        .split(',')
                        .map((v) => v.trim())
                        .filter(Boolean),
                    })
                  }}
                />
              </label>
              <label className="imp-check">
                <input
                  type="checkbox"
                  checked={!!options.trim}
                  onChange={(e) => change({ trim: e.target.checked })}
                />
                Trim outer whitespace
              </label>
              <label className="imp-check">
                <input
                  type="checkbox"
                  checked={!!options.pad}
                  onChange={(e) => change({ pad: e.target.checked })}
                />
                Pad short records with empty fields
              </label>
            </fieldset>
          )}
          {busy && <p role="status">Reading and validating all records…</p>}
          {error && (
            <div role="alert" className="imp-warn">
              {error}
            </div>
          )}
          {review && (
            <div aria-busy={busy} className="imp-results">
              {review.warnings.length > 0 && (
                <details className="imp-warn" open>
                  <summary>
                    <AlertTriangle size={15} />
                    Check import settings ({review.warnings.length})
                  </summary>
                  <ul>
                    {review.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </details>
              )}
              <h3>Column types and quality</h3>
              <p>
                All {review.count.toLocaleString()} rows checked. Each summary skips missing and invalid
                values in its column. Paired results require two valid values per row.
              </p>
              <div className="imp-table imp-quality" tabIndex={0} role="region" aria-label="Column quality">
                <table>
                  <thead>
                    <tr>
                      <th>Column</th>
                      <th>Type</th>
                      <th>Valid</th>
                      <th>Missing</th>
                      <th>Invalid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {review.columns.map((col) => (
                      <tr key={col.id}>
                        <th scope="row">{col.name}</th>
                        <td>
                          <select
                            disabled={accepting}
                            aria-label={'Type of ' + col.name}
                            value={col.kind}
                            onChange={(e) => {
                              setBusy(true)
                              setKinds({ ...kinds, [col.id]: e.target.value as Kind })
                            }}
                          >
                            {Object.entries(types).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                                {k === col.inferred ? ' · Auto' : ''}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>{col.valid.toLocaleString()}</td>
                        <td>
                          {col.missing.toLocaleString()}
                          {!!col.missing && (
                            <small>
                              Rows {col.blanks.join(', ')}
                              {col.missing > 3 && '…'}
                            </small>
                          )}
                        </td>
                        <td className={col.invalid ? 'imp-invalid' : ''}>
                          {col.invalid.toLocaleString()}
                          {!!col.invalid && (
                            <small>
                              {col.errors.join(', ')}
                              {col.invalid > 3 && '…'}
                            </small>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <h3>Source preview</h3>
              <p>
                First {review.rows.length} of {review.count.toLocaleString()} data rows. Changes appear below
                the original values. Long fields are shortened here.
              </p>
              <div className="imp-table" tabIndex={0} role="region" aria-label="Source preview">
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      {review.columns.map((c) => (
                        <th key={c.id}>{c.name}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {review.rows.map((row, i) => (
                      <tr key={i}>
                        <th scope="row">{i + 1}</th>
                        {row.map((c, j) => (
                          <td key={j} className="imp-raw">
                            {c.raw}
                            {c.result && <small className={c.invalid ? 'imp-invalid' : ''}>{c.result}</small>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
        <footer className="imp-footer">
          <button disabled={accepting} onClick={source ? back : onClose}>
            {source ? 'Back' : 'Cancel'}
          </button>
          {source ? (
            <button
              className="imp-primary"
              disabled={!canImport}
              onClick={() => {
                setAccepting(true)
                worker.current?.postMessage('accept')
              }}
            >
              {accepting ? 'Importing…' : 'Import data'}
            </button>
          ) : (
            mode === 'paste' && (
              <button className="imp-primary" disabled={!paste.trim()} onClick={previewPaste}>
                Review data
              </button>
            )
          )}
        </footer>
      </div>
    </dialog>
  )
}
