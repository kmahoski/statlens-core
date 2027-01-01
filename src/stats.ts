// All inputs are eligible observations. The snapshot layer owns row accounting.
const methods = {
  min: 'Minimum',
  max: 'Maximum',
  range: 'Maximum − minimum',
  sum: 'Compensated sum',
  mean: 'Arithmetic mean',
  median: 'Type 7 median',
  q1: 'Type 7 first quartile',
  q3: 'Type 7 third quartile',
  iqr: 'Third quartile − first quartile',
  sampleVariance: 'Sample variance (n − 1)',
  populationVariance: 'Population variance (n)',
  sampleSD: 'Sample standard deviation (n − 1)',
  populationSD: 'Population standard deviation (n)',
  mad: 'Median absolute deviation, unscaled',
  skewness: 'Adjusted Fisher–Pearson sample skewness',
  kurtosis: 'Bias-corrected Fisher excess kurtosis',
  lowerFence: 'Q1 − 1.5 × IQR',
  upperFence: 'Q3 + 1.5 × IQR',
  lowerWhisker: 'Lowest observation inside fences',
  upperWhisker: 'Highest observation inside fences',
} as const

type Metric = keyof typeof methods
export type Histogram = { method: string; edges: number[]; counts: number[] }
export type NumericSummary = Record<Metric, number | null> & {
  count: number
  reasons: Record<string, string>
  methods: Record<string, string>
  percentiles: { p: number; value: number | null; reason?: string }[]
  modes: number[]
  modeFrequency: number
  outliers: number[]
  histogram: Histogram
  warnings: string[]
}
export type FrequencySummary = {
  count: number
  distinct: number
  modes: string[]
  modeFrequency: number
  rows: { value: string; count: number; percentValid: number; percentAll: number }[]
}
export type Pearson = { count: number; r: number | null; reason?: string; method: string }

const rangeReason = 'Outside the reliable numerical range.'
const emptyReason = 'No valid observations.'
const constantReason = 'Requires nonzero variation.'
const cap = 100

function checkFinite(values: number[]) {
  if (!values.every(Number.isFinite)) {
    throw new RangeError('Only finite, eligible values may enter the statistical engine.')
  }
}

// Neumaier's compensated sum retains low-order terms lost to cancellation.
function accumulate(length: number, term: (i: number) => number) {
  let sum = 0
  let correction = 0
  for (let i = 0; i < length; i++) {
    const x = term(i)
    const next = sum + x
    correction += Math.abs(sum) >= Math.abs(x) ? sum - next + x : x - next + sum
    sum = next
  }
  return sum + correction
}

function location(sorted: number[]) {
  let low = 0
  let high = sorted.length - 1
  // Alternate signs while possible so huge opposing terms can cancel before overflow.
  let running = 0
  const sum = accumulate(sorted.length, () => {
    const x = running < 0 ? sorted[high--] : sorted[low++]
    running += x
    return x
  })
  if (Number.isFinite(sum)) return { sum, mean: sum / sorted.length }
  // The total can overflow while the arithmetic mean is representable.
  const scale = Math.max(Math.abs(sorted[0]), Math.abs(sorted[sorted.length - 1]))
  const mean = (accumulate(sorted.length, (i) => sorted[i] / scale) / sorted.length) * scale
  return { sum, mean }
}

function interpolate(a: number, b: number, t: number) {
  if (t === 0 || a === b) return a
  if (t === 1) return b
  // Opposing extreme endpoints can overflow on subtraction.
  if (a < 0 && b > 0) return t === 0.5 ? (a + b) / 2 : a * (1 - t) + b * t
  return t <= 0.5 ? a + (b - a) * t : b - (b - a) * (1 - t)
}

function quantile(sorted: number[], p: number) {
  const h = (sorted.length - 1) * p
  const j = Math.floor(h)
  return interpolate(sorted[j], sorted[Math.ceil(h)], h - j)
}

// Subtract a common offset before scaling. This preserves the centered residuals
// even when the rounded mean is indistinguishable from one of the observations.
function center(values: number[]) {
  const n = values.length
  let low = values[0],
    high = values[0]
  for (const value of values) {
    if (value < low) low = value
    if (value > high) high = value
  }
  const origin = interpolate(low, high, 0.5)
  const scale = Math.max(high - origin, origin - low)
  if (!scale) return null
  const deviations = values.map((value) => (value - origin) / scale)
  const shift = accumulate(n, (i) => deviations[i]) / n
  for (let i = 0; i < n; i++) deviations[i] -= shift
  const squares = accumulate(n, (i) => deviations[i] ** 2)
  return { deviations, scale, squares }
}

function repeated(sorted: number[]) {
  let modes: number[] = []
  let modeFrequency = 0
  for (let start = 0; start < sorted.length;) {
    let end = start + 1
    while (end < sorted.length && sorted[end] === sorted[start]) end++
    const count = end - start
    if (count > modeFrequency) {
      modeFrequency = count
      modes = []
    }
    if (count > 1 && count === modeFrequency) modes.push(sorted[start])
    start = end
  }
  return { modes, modeFrequency }
}

function bins(sorted: number[], iqr: number, requested: number | undefined, warnings: string[]): Histogram {
  const n = sorted.length
  const low = sorted[0],
    high = sorted[n - 1]
  if (low === high) return { method: 'Constant', edges: [low, high], counts: [n] }
  const width = (2 / Math.cbrt(n)) * iqr
  let count: number, method: string
  if (requested !== undefined) {
    count = requested
    method = 'Manual'
  } else if (n < 4 || width <= 0 || !Number.isFinite(width) || !Number.isFinite(high - low)) {
    count = 1 + Math.ceil(Math.log2(n))
    method = 'Sturges'
  } else {
    count = Math.ceil((high - low) / width)
    method = 'Freedman–Diaconis'
  }
  if (count > cap) {
    warnings.push('Histogram limited to 100 bins for legibility.')
    count = cap
  }
  const edges = [low]
  for (let i = 1; i < count; i++) {
    const edge = interpolate(low, high, i / count)
    if (edge > edges[edges.length - 1] && edge < high) edges.push(edge)
  }
  if (edges.length !== count)
    warnings.push('Indistinguishable histogram edges were merged at binary64 precision.')
  edges.push(high)
  const counts = Array<number>(edges.length - 1).fill(0)
  let index = 0
  for (const x of sorted) {
    while (index < counts.length - 1 && x >= edges[index + 1]) index++
    counts[index]++
  }
  return { method, edges, counts }
}

/** Percentile requests are probabilities in [0, 1]. Inputs are never mutated. */
export function numeric(values: number[], percentiles: number[] = [], binCount?: number): NumericSummary {
  checkFinite(values)
  if (percentiles.some((p) => !Number.isFinite(p) || p < 0 || p > 1)) {
    throw new RangeError('Each percentile must be a probability between 0 and 1.')
  }
  if (binCount !== undefined && (!Number.isInteger(binCount) || binCount < 1)) {
    throw new RangeError('Choose a positive integer bin count.')
  }
  const sorted = values.slice().sort((a, b) => a - b)
  const count = sorted.length
  const reasons: Record<string, string> = {}
  const warnings: string[] = []
  const measurements = {} as Record<Metric, number | null>
  function set(key: Metric, value: number | null, reason?: string) {
    if (value === null || !Number.isFinite(value)) {
      measurements[key] = null
      reasons[key] = reason ?? rangeReason
      if (!reason) warnings.push(methods[key] + ' is outside the reliable numerical range.')
    } else measurements[key] = value
  }

  if (!count) {
    for (const key of Object.keys(methods) as Metric[]) set(key, null, emptyReason)
    return {
      ...measurements,
      count,
      methods,
      reasons,
      warnings,
      modes: [],
      modeFrequency: 0,
      outliers: [],
      histogram: { method: 'Empty', edges: [], counts: [] },
      percentiles: percentiles.map((p) => ({ p, value: null, reason: emptyReason })),
    }
  }

  const low = sorted[0],
    high = sorted[count - 1]
  const { mean, sum } = location(sorted)
  const q1 = quantile(sorted, 0.25),
    median = quantile(sorted, 0.5),
    q3 = quantile(sorted, 0.75)
  const iqr = q3 - q1
  const absolute = sorted.map((x) => Math.abs(x - median)).sort((a, b) => a - b)
  set('min', low)
  set('max', high)
  set('range', high - low)
  set('sum', sum)
  set('mean', mean === 0 && sum !== 0 ? null : mean)
  set('median', median)
  set('q1', q1)
  set('q3', q3)
  set('iqr', iqr)
  set('mad', quantile(absolute, 0.5))

  const centered = center(sorted)
  for (const sample of [true, false]) {
    const varianceKey = sample ? 'sampleVariance' : 'populationVariance'
    const sdKey = sample ? 'sampleSD' : 'populationSD'
    if (sample && count < 2) {
      set(varianceKey, null, 'Requires at least 2 observations.')
      set(sdKey, null, 'Requires at least 2 observations.')
    } else if (!centered) {
      set(varianceKey, 0)
      set(sdKey, 0)
    } else {
      const v = centered.squares / (sample ? count - 1 : count)
      // Restore scale in this order so representable SDs survive variance overflow.
      const variance = v * centered.scale * centered.scale
      const sd = Math.sqrt(v) * centered.scale
      set(varianceKey, variance === 0 ? null : variance)
      set(sdKey, sd === 0 ? null : sd)
    }
  }
  for (const key of ['skewness', 'kurtosis'] as const) {
    const required = key === 'skewness' ? 3 : 4
    if (count < required) set(key, null, 'Requires at least ' + required + ' observations.')
    else if (!centered) set(key, null, constantReason)
    else {
      const m2 = centered.squares / count
      const moment = accumulate(count, (i) => centered.deviations[i] ** required) / count
      if (key === 'skewness') {
        const g1 = moment / m2 ** 1.5
        set(key, (Math.sqrt(count * (count - 1)) / (count - 2)) * g1)
      } else {
        const g2 = moment / (m2 * m2) - 3
        set(key, ((count - 1) / ((count - 2) * (count - 3))) * ((count + 1) * g2 + 6))
      }
    }
  }

  // An overflowed fence is beyond every finite observation on its side.
  const span = 1.5 * iqr
  const lower = Number.isFinite(span) ? q1 - span : q1 - iqr - iqr / 2
  const upper = Number.isFinite(span) ? q3 + span : q3 + iqr + iqr / 2
  set('lowerFence', lower)
  set('upperFence', upper)
  let first = 0,
    last = count - 1
  while (sorted[first] < lower) first++
  while (sorted[last] > upper) last--
  set('lowerWhisker', sorted[first])
  set('upperWhisker', sorted[last])
  const outliers = sorted.slice(0, first).concat(sorted.slice(last + 1))

  return {
    ...measurements,
    count,
    methods,
    reasons,
    warnings,
    ...repeated(sorted),
    outliers,
    histogram: bins(sorted, iqr, binCount, warnings),
    percentiles: percentiles.map((p) => ({ p, value: quantile(sorted, p) })),
  }
}

export function frequencies(values: string[], considered = values.length): FrequencySummary {
  if (!Number.isSafeInteger(considered) || considered < values.length) {
    throw new RangeError('Considered rows must include every valid observation.')
  }
  const tally = new Map<string, number>()
  for (const value of values) tally.set(value, (tally.get(value) ?? 0) + 1)
  const rows = Array.from(tally, ([value, count]) => ({
    value,
    count,
    percentValid: (100 * count) / values.length,
    percentAll: (100 * count) / considered,
  }))
  rows.sort((a, b) => b.count - a.count || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0))
  const modeFrequency = rows[0]?.count ?? 0
  const modes =
    modeFrequency < 2 ? [] : rows.filter((row) => row.count === modeFrequency).map((row) => row.value)
  return { count: values.length, distinct: rows.length, modeFrequency, modes, rows }
}

export function pearson(pairs: { x: number; y: number }[]): Pearson {
  const count = pairs.length
  const method = 'Pearson product-moment correlation, complete pairs'
  const xs = pairs.map((p) => p.x),
    ys = pairs.map((p) => p.y)
  checkFinite(xs)
  checkFinite(ys)
  if (count < 2) return { count, method, r: null, reason: 'Requires at least 2 complete pairs.' }
  const x = center(xs),
    y = center(ys)
  if (!x || !y) return { count, method, r: null, reason: 'Both variables must vary.' }
  const cross = accumulate(count, (i) => x.deviations[i] * y.deviations[i])
  const r = cross / Math.sqrt(x.squares * y.squares)
  if (!Number.isFinite(r)) return { count, method, r: null, reason: rangeReason }
  return { count, method, r: Math.max(-1, Math.min(1, r)) }
}
