import { describe, expect, it } from 'vitest'
import { frequencies, numeric, pearson } from './stats'

function close(actual: number | null, expected: number, relative = 1e-12, absolute = 1e-13) {
  expect(actual).not.toBeNull()
  expect(Math.abs(actual! - expected)).toBeLessThanOrEqual(absolute + relative * Math.abs(expected))
}

describe('reference cases', () => {
  it('agrees with the hand-computed five-number fixture', () => {
    const result = numeric([1, 2, 3, 4, 5])
    expect(result).toMatchObject({
      count: 5,
      min: 1,
      max: 5,
      sum: 15,
      mean: 3,
      median: 3,
      q1: 2,
      q3: 4,
      iqr: 2,
      range: 4,
      sampleVariance: 2.5,
      populationVariance: 2,
      mad: 1,
      skewness: 0,
      modes: [],
    })
    close(result.kurtosis, -1.2)
    close(result.sampleSD, Math.sqrt(2.5))
    close(result.populationSD, Math.SQRT2)
  })

  it('uses observed whiskers and includes potential outliers in statistics', () => {
    expect(numeric([1, 2, 2, 3, 100])).toMatchObject({
      count: 5,
      q1: 2,
      q3: 3,
      iqr: 1,
      mean: 21.6,
      lowerWhisker: 1,
      upperWhisker: 3,
      lowerFence: 0.5,
      upperFence: 4.5,
      outliers: [100],
      modes: [2],
      modeFrequency: 2,
    })
    expect(numeric([-3, 0, 1, 2, 5]).outliers).toEqual([]) // Observations on fences.
  })

  it('agrees with independent NumPy and SciPy fixtures', () => {
    // CPython 3.12.14, NumPy 2.3.5 percentile(method="linear"), var/std(ddof=0,1).
    // SciPy 1.17.0 median_abs_deviation(scale=1), skew(bias=False),
    // kurtosis(fisher=True, bias=False), pearsonr(values, arange(1,11)).
    const values = [-9.375, -5.5, -2, -2, 0.25, 2.125, 3.21, 9.5, 19.375, 42.125]
    const result = numeric(values, [0.1, 0.9])
    close(result.sum, 57.71)
    close(result.mean, 5.771)
    close(result.range, 51.5)
    close(result.median, 1.1875)
    close(result.q1, -2)
    close(result.q3, 7.9275)
    close(result.mad, 4.9375)
    close(result.percentiles[0].value, -5.8875)
    close(result.percentiles[1].value, 21.65)
    close(result.sampleVariance, 227.5705211111111)
    close(result.populationVariance, 204.813469)
    close(result.sampleSD, 15.085440699930219)
    close(result.populationSD, 14.31130563575525)
    close(result.skewness, 1.8018335514176587)
    close(result.kurtosis, 3.4922786451377315)
    close(pearson(values.map((x, i) => ({ x, y: i + 1 }))).r, 0.8668179069125322)
  })
})

describe('eligibility and edge cases', () => {
  it('explains unavailable measurements for an empty eligible set', () => {
    const empty = numeric([], [0.25])
    expect(empty).toMatchObject({
      count: 0,
      modes: [],
      outliers: [],
      histogram: { edges: [], counts: [] },
      percentiles: [{ p: 0.25, value: null, reason: 'No valid observations.' }],
    })
    for (const key of Object.keys(empty.methods)) {
      expect(empty[key as keyof typeof empty]).toBeNull()
      expect(empty.reasons[key]).toBeTruthy()
    }
  })

  it('enforces minimum sample sizes separately from constant-data checks', () => {
    const one = numeric([-7], [0, 0.75, 1])
    expect(one).toMatchObject({
      mean: -7,
      populationSD: 0,
      sampleVariance: null,
      sampleSD: null,
      q3: -7,
      mad: 0,
      lowerWhisker: -7,
      upperWhisker: -7,
      histogram: { edges: [-7, -7], counts: [1] },
    })
    expect(one.reasons.sampleSD).toMatch(/2 observations/)
    expect(one.percentiles.map((item) => item.value)).toEqual([-7, -7, -7])
    const two = numeric([-6, -2], [0, 0.25, 0.5, 1])
    expect(two.percentiles.map((item) => item.value)).toEqual([-6, -5, -4, -2])
    expect(two).toMatchObject({ sampleVariance: 8, populationVariance: 4, skewness: null, kurtosis: null })
    expect(numeric([1, 2, 3]).reasons.kurtosis).toMatch(/4 observations/)
    const flat = numeric([9, 9, 9, 9])
    expect(flat).toMatchObject({ sampleSD: 0, skewness: null, kurtosis: null, modes: [9], modeFrequency: 4 })
    expect(flat.reasons.kurtosis).toMatch(/variation/)
  })

  it('keeps tied modes and distinguishes values before display rounding', () => {
    const result = numeric([1, 1.0000000001, 1, 1.0000000001, 4, 6])
    expect(result.modes).toEqual([1, 1.0000000001])
    expect(result.modeFrequency).toEqual(2)
    expect(numeric([1, 2, 3]).modes).toEqual([])
  })

  it('refuses nonfinite data, invalid probabilities and invalid bin counts', () => {
    for (const invalid of [NaN, -Infinity, Infinity]) {
      expect(() => numeric([0, invalid])).toThrow(/finite/)
      expect(() => pearson([{ x: invalid, y: 0 }])).toThrow(/finite/)
    }
    for (const p of [NaN, Infinity, -0.01, 1.01]) expect(() => numeric([1], [p])).toThrow(/probability/)
    for (const n of [NaN, Infinity, 0, 2.5]) expect(() => numeric([1], [], n)).toThrow(/integer/)
  })
})

describe('conditioning and numerical range', () => {
  it('retains the contribution of tiny terms after cancellation', () => {
    const result = numeric([-1e300, 1e-200, 1e300])
    close(result.sum, 1e-200, 1e-14, 0)
    close(result.mean, 1e-200 / 3, 1e-14, 0)
    expect(numeric([-1e308, -1e308, 1, 1e308, 1e308]).sum).toBe(1)
  })

  it('preserves deviations at large offsets', () => {
    const values = [0, 2, 4, 6, 8].map((x) => x + 1e16)
    const result = numeric(values)
    expect(result.mean).toBe(1e16 + 4)
    close(result.sampleVariance, 10)
    close(result.kurtosis, -1.2)
    close(numeric([1e16, 1e16 + 2]).sampleVariance, 2)
  })

  it('keeps representable quantities when other results exceed binary64 limits', () => {
    const huge = numeric([Number.MAX_VALUE, Number.MAX_VALUE])
    expect(huge.sum).toBeNull()
    expect(huge.reasons.sum).toMatch(/range/)
    expect(huge.mean).toBe(Number.MAX_VALUE)
    const wide = numeric([-1e308, 0, 1e308])
    expect(wide).toMatchObject({ sampleVariance: null, sampleSD: 1e308, range: null, median: 0 })
    expect(wide.warnings.length).toBeGreaterThan(0)
    const tiny = numeric([-1e-250, 0, 1e-250])
    expect(tiny.sampleVariance).toBeNull()
    close(tiny.sampleSD, 1e-250, 1e-12, 0)
    for (const summary of [huge, wide, tiny]) {
      JSON.stringify(summary, (_, value) => {
        if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true)
        return value
      })
    }
  })
})

describe('histogram and boxplot', () => {
  it('assigns internal edge ties to the right bin and includes both endpoints', () => {
    const result = numeric([0, 1, 1, 3, 4], [], 4)
    expect(result.histogram).toEqual({ method: 'Manual', edges: [0, 1, 2, 3, 4], counts: [1, 2, 0, 2] })
    expect(numeric([1, 2, 3, 4, 5]).histogram).toEqual({
      method: 'Freedman–Diaconis',
      edges: [1, 3, 5],
      counts: [2, 3],
    })
  })

  it('uses Sturges when IQR vanishes and retains every flagged observation', () => {
    const result = numeric([-2, 0, 0, 0, 0, 0, 8])
    expect(result).toMatchObject({ iqr: 0, lowerWhisker: 0, upperWhisker: 0, outliers: [-2, 8] })
    expect(result.histogram.method).toBe('Sturges')
    expect(result.histogram.counts).toHaveLength(4)
    expect(numeric([2, 3]).histogram.method).toBe('Sturges')
    expect(numeric([1, 1, 1]).histogram.counts).toEqual([3])
  })

  it('discloses the bin cap and merged edges', () => {
    const capped = numeric([0, 1, 2, 3, 1e6])
    expect(capped.histogram.counts).toHaveLength(100)
    expect(capped.warnings.join()).toMatch(/100 bins/)
    const merged = numeric([1e16, 1e16 + 2], [], 6)
    expect(merged.histogram.counts).toEqual([2])
    expect(merged.warnings.join()).toMatch(/merged/)
  })
})

describe('frequencies and relationships', () => {
  it('uses distinct denominators and retains every category and tied mode', () => {
    const result = frequencies(['NA', 'A', 'NA', 'A', '__proto__'], 8)
    expect(result).toMatchObject({ count: 5, distinct: 3, modes: ['A', 'NA'], modeFrequency: 2 })
    expect(result.rows[0]).toEqual({ value: 'A', count: 2, percentValid: 40, percentAll: 25 })
    expect(result.rows.reduce((total, row) => total + row.count, 0)).toBe(5)
    expect(frequencies([], 3)).toMatchObject({ count: 0, distinct: 0, rows: [], modes: [] })
    expect(frequencies(['a', 'b']).modes).toEqual([])
    expect(() => frequencies(['x'], 0)).toThrow(/considered/i)
  })

  it('requires two complete pairs with variation in both axes', () => {
    expect(pearson([1, 2, 3, 4, 5].map((x) => ({ x, y: 2 * x })))).toMatchObject({ count: 5, r: 1 })
    const pairs = [0, 1, 2].map((x) => ({ x: 1e15 + x, y: -x * 1e-240 }))
    close(pearson(pairs).r, -1)
    for (const invalid of [
      [],
      [{ x: 1, y: 2 }],
      [
        { x: 1, y: 2 },
        { x: 1, y: 3 },
      ],
      [
        { x: 1, y: 2 },
        { x: 4, y: 2 },
      ],
    ]) {
      expect(pearson(invalid)).toMatchObject({ r: null, reason: expect.any(String), count: invalid.length })
    }
  })
})

it('preserves counts, quantile order, permutation and affine identities across generated datasets', () => {
  let seed = 0x5e71
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  const ps = Array.from({ length: 21 }, (_, i) => i / 20)
  for (let trial = 1; trial <= 60; trial++) {
    const data = Array.from({ length: 4 + trial }, () => Math.floor(random() * 41) - 20)
    const before = data.slice()
    const summary = numeric(data, ps)
    expect(data).toEqual(before)
    expect(numeric([...data].reverse(), ps)).toEqual(summary)
    const shift = 2 ** 25
    const scaled = numeric(data.map((x) => shift - 4 * x))
    close(scaled.mean, shift - 4 * summary.mean!)
    close(scaled.median, shift - 4 * summary.median!)
    close(scaled.sampleVariance, 16 * summary.sampleVariance!)
    close(scaled.mad, 4 * summary.mad!)
    close(scaled.skewness, -summary.skewness!)
    close(scaled.kurtosis, summary.kurtosis!)
    const quantiles = summary.percentiles.map((item) => item.value!)
    expect(quantiles).toEqual([...quantiles].sort((a, b) => a - b))
    for (const { counts, edges } of [summary.histogram, numeric(data, [], trial).histogram]) {
      expect(counts.reduce((total, count) => total + count, 0)).toEqual(data.length)
      expect(edges.length).toEqual(counts.length + 1)
      expect(edges[0]).toBe(summary.min)
      expect(edges[edges.length - 1]).toBe(summary.max)
    }
    const pairs = data.map((x, i) => ({ x, y: i ** 2 }))
    close(pearson([...pairs].reverse()).r, pearson(pairs).r!)
  }
})
