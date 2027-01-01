import { cell, parse, quality, type Kind, type Parsed, type Settings } from './import'

type Overview = { data: Parsed; indices: number[] }
type Request = { bytes: Uint8Array; settings: Partial<Settings>; kinds: Record<string, Kind> }
function preview(parsed: Parsed, kinds: Request['kinds']) {
  const columns = parsed.columns.map((column, index) => {
    const inferred = column.kind
    column.kind = kinds[column.id] ?? inferred
    return { ...column, inferred, ...quality(parsed, column, index) }
  })
  const rows = parsed.rows.slice(0, 8).map((row) =>
    row.map((raw, i) => {
      const value = cell(raw, columns[i], parsed.settings)
      return {
        raw: raw.length > 180 ? raw.slice(0, 180) + '…' : raw,
        result:
          value === undefined
            ? 'Invalid'
            : value === null
              ? 'Missing'
              : String(value) !== raw
                ? String(value).slice(0, 180)
                : '',
        invalid: value === undefined,
      }
    }),
  )
  return { columns, rows, count: parsed.rows.length, settings: parsed.settings, warnings: parsed.warnings }
}

export type Preview = ReturnType<typeof preview>

let full: Parsed | undefined
self.onmessage = ({ data }: MessageEvent<Request | Overview | 'accept'>) => {
  try {
    if (data === 'accept') {
      if (!full) throw new Error('Run the preview again before importing.')
      self.postMessage({ full })
      return
    }
    if ('indices' in data) {
      const subset = { ...data.data, rows: data.indices.map((i) => data.data.rows[i]) }
      self.postMessage({ counts: subset.columns.map((c, i) => quality(subset, c, i)) })
      return
    }
    full = parse(data.bytes, data.settings)
    self.postMessage({ preview: preview(full, data.kinds) })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Unable to parse this source.' })
  }
}
