import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { type Recipe, type Filter, operators } from './model'
import { Modal } from './ui'
export function Filters({
  recipe,
  close,
  save,
}: {
  recipe: Recipe
  close: () => void
  save: (filters: Filter[]) => void
}) {
  const base: Filter = {
    field: recipe.view === 'Categories' ? (recipe.cat < 0 ? 0 : recipe.cat) : Math.max(0, recipe.x),
    op: 'is',
    value: '',
  }
  const [rows, set] = useState<Filter[]>(recipe.filters.length ? recipe.filters : [base])
  function change(i: number, p: Partial<Filter>) {
    set(rows.map((f, j) => (j === i ? { ...f, ...p } : f)))
  }
  const valid = rows.every(
    (f) =>
      operators.indexOf(f.op) >= 7 ||
      (f.value.trim() !== '' &&
        (recipe.columns[f.field].kind !== 'numeric' || f.op === 'contains' || Number.isFinite(+f.value))),
  )
  return (
    <Modal title="Filter rows" close={close} wide>
      <p className="hint">
        Rows must match all conditions. Numeric filters use a decimal point. Text matches are case-sensitive
        except for “contains”.
      </p>
      {rows.map((f, i) => (
        <div className="filter" key={i}>
          <select aria-label="Column" value={f.field} onChange={(e) => change(i, { field: +e.target.value })}>
            {recipe.columns.map((c, k) => (
              <option key={k} value={k}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Condition"
            value={f.op}
            onChange={(e) => change(i, { op: e.target.value as Filter['op'] })}
          >
            {operators.map((op) => (
              <option key={op}>{op}</option>
            ))}
          </select>
          {operators.indexOf(f.op) < 7 ? (
            <input
              aria-label="Filter value"
              placeholder="Value"
              value={f.value}
              onChange={(e) => change(i, { value: e.target.value })}
            />
          ) : (
            <span />
          )}
          <button
            className="icon-btn"
            aria-label="Remove filter"
            onClick={() => set(rows.filter((_, j) => j !== i))}
          >
            <X />
          </button>
        </div>
      ))}
      <button className="text-button" disabled={rows.length >= 30} onClick={() => set([...rows, base])}>
        <Plus />
        Add condition
      </button>
      <footer>
        <button className="text-button" onClick={() => save([])}>
          Clear filters
        </button>
        <span className="spacer" />
        <button className="btn" onClick={close}>
          Cancel
        </button>
        <button className="btn primary" disabled={!valid} onClick={() => save(rows)}>
          Apply filters
        </button>
      </footer>
    </Modal>
  )
}
