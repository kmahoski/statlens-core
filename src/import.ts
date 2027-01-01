import Papa from 'papaparse'

export type Kind = 'numeric' | 'categorical' | 'boolean' | 'date' | 'identifier' | 'text'
export type Column = { id: string; name: string; original: string; kind: Kind; trim: boolean }
export type Settings = {
  delimiter: ',' | ';' | '|' | '\t' | 'single'
  encoding: string
  header: boolean
  decimal: '.' | ','
  grouping: string
  missing: string[]
  date: 'ISO' | 'DMY' | 'MDY'
  trim: boolean
  pad: boolean
}
export type Parsed = { columns: Column[]; rows: string[][]; settings: Settings; warnings: string[] }
export const MAX_BYTES = 48 * 1024 * 1024
const MAX_ROWS = 500_000
const MAX_CELLS = 4_000_000
const MAX_COLS = 1000

const plain = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
const zeroPrefix = /^[+-]?0\d/
const nonfinite = /^[+-]?(?:inf(?:inity)?|nan)$/i
const bool = /^(?:true|false|yes|no)$/i
const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/
const iso =
  /^(\d{4}-\d{2}-\d{2})(?:[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)?$/

function dateValue(value: string, format: Settings['date']) {
  if (format !== 'ISO') {
    const parts = slash.exec(value)
    if (!parts) return
    const [, a, b, y] = parts
    const [d, m] = format === 'DMY' ? [a, b] : [b, a]
    value = y + '-' + m.padStart(2, '0') + '-' + d.padStart(2, '0')
  }
  const match = iso.exec(value)
  if (!match || !Number.isFinite(Date.parse(value))) return
  if (new Date(match[1]).toISOString().slice(0, 10) === match[1]) return value
}

function numeric(value: string, { decimal, grouping }: Settings) {
  if (grouping && value.includes(grouping)) {
    const [whole, fraction] = value.split(/[eE]/)[0].split(decimal)
    const groups = whole.replace(/^[+-]/, '').split(grouping)
    if (groups.length < 2 || !/^\d{1,3}$/.test(groups[0]) || groups.slice(1).some((x) => !/^\d{3}$/.test(x)))
      return
    if (fraction?.includes(grouping) || value.split(/[eE]/)[1]?.includes(grouping)) return
    value = value.replaceAll(grouping, '')
  }
  if (decimal === ',') {
    if (value.includes('.')) return
    value = value.replace(',', '.')
  }
  if (!plain.test(value)) return
  const n = Number(value)
  if (!Number.isFinite(n) || (Number.isInteger(n) && !Number.isSafeInteger(n))) return
  if (n === 0 && /[1-9]/.test(value.split(/[eE]/)[0])) return
  return n
}

export function cell(raw: string, col: Column, settings: Settings): number | string | null | undefined {
  const text = col.trim ? raw.trim() : raw
  if (text === '' || settings.missing.includes(text)) return null
  if (col.kind === 'numeric') return numeric(text, settings)
  if (col.kind === 'date') return dateValue(text, settings.date)
  if (col.kind === 'boolean')
    return bool.test(text) ? (/^(true|yes)$/i.test(text) ? 'True' : 'False') : undefined
  return text
}

function infer(rows: string[][], i: number, name: string, s: Settings, warnings: string[]): Kind {
  let n = 0,
    numbers = 0,
    nonfiniteCount = 0,
    dates = 0,
    bools = 0,
    long = 0
  let ambiguousDate = 0,
    ambiguousNumber = 0,
    preserve = 0,
    space = 0
  for (let j = 0; j < rows.length; j++) {
    const raw = rows[j][i]
    const v = s.trim ? raw.trim() : raw
    if (!v || s.missing.includes(v)) continue
    n++
    if (!space && v.trim() !== v) space = j + 1
    if (!ambiguousDate && slash.test(v)) ambiguousDate = j + 1
    if (!ambiguousNumber && /^[+-]?\d+(?:[., ]\d+)+$/.test(v) && (v.includes(',') || /[. ]\d{3}$/.test(v)))
      ambiguousNumber = j + 1
    if (bool.test(v)) bools++
    if (v.length > 60) long++
    if (dateValue(v, s.date)) dates++
    const number = numeric(v, s)
    if (number !== undefined) numbers++
    else if (nonfinite.test(v) || plain.test(v)) nonfiniteCount++
    if (
      !preserve &&
      ((zeroPrefix.test(v) && !slash.test(v) && !iso.test(v)) ||
        (plain.test(v) && Number.isInteger(Number(v)) && !Number.isSafeInteger(Number(v))))
    )
      preserve = j + 1
  }
  const warn = (row: number, message: string) => {
    if (row) warnings.push(name + ' · row ' + row + ' — ' + message)
  }
  warn(space, 'Outer whitespace is preserved.')
  warn(ambiguousDate, 'Check date order. Selected format is ' + s.date + '.')
  warn(ambiguousNumber, 'Check decimal and grouping separators before importing.')
  warn(preserve, 'Leading zeros or large integers found. Kept as identifiers by default.')
  if (
    preserve ||
    /(?:^|[\s_-])(?:id|identifier|code|zip|postal|postcode|phone|sku)(?:$|[\s_-])/i.test(name) ||
    /[a-z]ID$/.test(name)
  )
    return 'identifier'
  if (!n) return 'categorical'
  if (numbers && (numbers + nonfiniteCount) / n >= 0.6) return 'numeric'
  if (dates / n >= 0.8) return 'date'
  if (bools === n) return 'boolean'
  return long / n >= 0.3 ? 'text' : 'categorical'
}

function decode(bytes: Uint8Array, requested?: string) {
  if (bytes.length > MAX_BYTES) throw new Error('This file exceeds the 48 MiB import limit.')
  const bom =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? 'utf-16le'
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? 'utf-16be'
        : 'utf-8'
  const encoding = requested || bom
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes)
    if (text.includes('\0')) throw new Error()
    return { encoding, text }
  } catch {
    throw new Error('Unable to decode this file. Check the encoding or choose a delimited text file.')
  }
}

function detect(text: string) {
  const result = Papa.parse<string[]>(text, { preview: 10, delimitersToGuess: ['\t', ';', ',', '|'] })
  if (!result.errors.some((e) => e.code === 'UndetectableDelimiter')) return result.meta.delimiter
  // A short row can defeat consistency-based detection. Try the first record alone.
  const head = Papa.parse<string[]>(text, { preview: 1, delimitersToGuess: ['\t', ';', ',', '|'] })
  return head.data[0]?.length > 1 ? head.meta.delimiter : 'single'
}

function read(text: string, delimiter: string) {
  const rows: string[][] = []
  let cells = 0
  Papa.parse<string[]>(text, {
    delimiter: delimiter === 'single' ? '\0' : delimiter,
    step(record) {
      const error = record.errors[0]
      if (error)
        throw new Error(
          'Record ' + (rows.length + 1) + ': ' + error.message + '. Check quoting and delimiter.',
        )
      const fields = record.data
      cells += fields.length
      if (fields.length > MAX_COLS)
        throw new Error('More than 1,000 columns. Check the delimiter or split the file.')
      if (rows.length > MAX_ROWS + 1 || cells > MAX_CELLS + MAX_COLS + 1)
        throw new Error(
          'Import supports up to 500,000 rows and 4 million cells. Split this file into smaller tables.',
        )
      rows.push(fields)
    },
  })
  if (/[\r\n]$/.test(text) && rows.at(-1)?.length === 1 && rows.at(-1)?.[0] === '') rows.pop()
  return rows
}

export function parse(bytes: Uint8Array, settings: Partial<Settings> = {}): Parsed {
  const { encoding, text } = decode(bytes, settings.encoding)
  if (!text.trim()) throw new Error('The source is empty. Choose a file or paste a column of values.')
  const delimiter = (settings.delimiter || detect(text)) as Settings['delimiter']
  if (!['single', ',', '\t', ';', '|'].includes(delimiter)) throw new Error('Choose a supported delimiter.')
  const rows = read(text, delimiter)
  const looksLikeData = (v: string) =>
    plain.test(v.trim().replace(',', '.')) ||
    iso.test(v) ||
    slash.test(v) ||
    bool.test(v) ||
    nonfinite.test(v)
  const firstLooksLikeData = rows[0].some(looksLikeData)
  const repeatedFirst = rows
    .slice(1, 100)
    .some((row) => row.length === rows[0].length && row.every((v, i) => v === rows[0][i]))
  const header = settings.header ?? (rows.length > 1 && !firstLooksLikeData && !repeatedFirst)
  const s: Settings = {
    encoding,
    delimiter,
    header,
    decimal: settings.decimal ?? '.',
    grouping: settings.grouping ?? '',
    missing: settings.missing ?? [],
    date: settings.date ?? 'ISO',
    trim: settings.trim ?? false,
    pad: settings.pad ?? false,
  }
  if (s.decimal === s.grouping) throw new Error('Choose different decimal and grouping separators.')
  const warnings: string[] = []
  if (header && !rows.slice(1, 20).some((row) => row.some(looksLikeData)))
    warnings.push(
      'The first record is used as column names. If it contains observations, set Header to None.',
    )
  const expected = rows[0].length
  let width = expected,
    mismatches = 0
  const examples: string[] = []
  rows.forEach((row, j) => {
    width = Math.max(width, row.length)
    if (row.length !== expected) {
      mismatches++
      if (examples.length < 4) examples.push('record ' + (j + 1) + ' has ' + row.length)
    }
  })
  if (mismatches) {
    const issue =
      'Inconsistent widths in ' +
      mismatches +
      ' records. First record has ' +
      expected +
      ' fields, ' +
      examples.join(', ') +
      '.'
    if (!s.pad) throw new Error(issue + ' Correct the source, change the delimiter or allow padding.')
    warnings.push(issue + ' Short records padded with empty fields to ' + width + ' columns.')
  }
  if (
    delimiter === ',' &&
    !header &&
    width === 2 &&
    rows.slice(0, 20).some((row) => /^[-+]?\d+$/.test(row[0]) && /^\d+$/.test(row[1]))
  )
    warnings.push(
      'Commas separate two columns. For decimal commas in one column, choose Single column and decimal comma.',
    )
  const original = header ? rows.shift()! : []
  if (!rows.length) throw new Error('No data rows. Turn off the header setting or add more records.')
  if (rows.length > MAX_ROWS || width * rows.length > MAX_CELLS)
    throw new Error(
      'Import supports up to 500,000 rows and 4 million cells. Split this file into smaller tables.',
    )
  if (mismatches) for (const row of rows) while (row.length < width) row.push('')
  const used = new Set<string>()
  const columns = Array.from({ length: width }, (_, i) => {
    const raw = original[i] ?? ''
    const base = raw.trim() || 'Column ' + (i + 1)
    let name = base,
      suffix = 2
    while (used.has(name)) name = base + ' (' + suffix++ + ')'
    used.add(name)
    if (header && raw !== name)
      warnings.push('Header ' + (i + 1) + ' ' + JSON.stringify(raw) + ' displayed as ' + name + '.')
    const kind = infer(rows, i, name, s, warnings)
    return { id: 'c' + (i + 1), original: raw, name, kind, trim: s.trim }
  })
  return { rows, columns, warnings, settings: s }
}

export function quality(parsed: Parsed, column: Column, index: number) {
  let valid = 0,
    missing = 0,
    invalid = 0
  const errors: string[] = [],
    blanks: number[] = []
  parsed.rows.forEach((row, i) => {
    const result = cell(row[index], column, parsed.settings)
    if (result === undefined) {
      invalid++
      if (errors.length < 3)
        errors.push('row ' + (i + 1) + ' (' + JSON.stringify(row[index].slice(0, 40)) + ')')
    } else if (result === null) {
      missing++
      if (blanks.length < 3) blanks.push(i + 1)
    } else valid++
  })
  return { valid, missing, invalid, errors, blanks }
}
