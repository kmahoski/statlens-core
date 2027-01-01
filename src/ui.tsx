import { useEffect, useRef, useState, type ReactNode } from 'react'
import { X, ChevronLeft, ChevronRight, Check } from 'lucide-react'
import type { Table } from './exports'
import { fmt } from './analysis'

export function Modal({
  title,
  children,
  close,
  wide = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      className={'modal' + (wide ? ' wide' : '')}
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div>
        <header>
          <h2>{title}</h2>
          <button className="icon-btn" onClick={close} aria-label="Close">
            <X />
          </button>
        </header>
        <section>{children}</section>
      </div>
    </dialog>
  )
}
export function Prompt({
  title,
  initial,
  submit,
  close,
  label = 'Save',
  children,
}: {
  title: string
  initial: string
  submit: (name: string) => void
  close: () => void
  label?: string
  children?: ReactNode
}) {
  const [name, set] = useState(initial)
  return (
    <Modal title={title} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) submit(name.trim())
        }}
      >
        {children}
        <label className="field">
          Name
          <input
            required
            autoFocus
            maxLength={180}
            onFocus={(e) => e.target.select()}
            value={name}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <footer>
          <button type="button" className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" disabled={!name.trim()}>
            {label}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
export function CheckBox({
  checked,
  onChange,
  children,
}: {
  checked: boolean
  onChange: (b: boolean) => void
  children: ReactNode
}) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <Check size={13} />
      </span>
      {children}
    </label>
  )
}
export function Sheet({ table, prec = 2, raw = false }: { table: Table; prec?: number; raw?: boolean }) {
  const [num, set] = useState(0)
  const pages = Math.ceil(table.rows.length / 50),
    page = Math.min(num, Math.max(0, pages - 1))
  return (
    <>
      <div className="scroll">
        <table className="sheet">
          <thead>
            <tr>
              {table.headers.map((t, i) => (
                <th key={i}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.slice(page * 50, page * 50 + 50).map((row, i) => (
              <tr key={i}>
                {row.map((v, j) => (
                  <td
                    key={j}
                    className={typeof v === 'number' ? 'num' : ''}
                    title={v == null ? 'Unavailable' : String(v)}
                  >
                    {typeof v === 'number' && !raw && !Number.isInteger(v) ? fmt(v, prec) : (v ?? '—')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!table.rows.length && <p className="hint">No valid observations.</p>}
      </div>
      {pages > 1 && (
        <div className="pager">
          <button
            className="icon-btn"
            disabled={!page}
            aria-label="Previous page"
            onClick={() => set(page - 1)}
          >
            <ChevronLeft />
          </button>
          {page + 1} of {pages}
          <button
            className="icon-btn"
            disabled={page === pages - 1}
            aria-label="Next page"
            onClick={() => set(page + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
    </>
  )
}
