import { scaleLinear } from 'd3-scale'
import { extent } from 'd3-array'
import { format } from 'd3-format'
import { type Snapshot, fmt } from './analysis'
import { analysisTitle, chartName } from './model'

const esc = (s: unknown) =>
  String(s)
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
const trim = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
const f = format(',.5~g')
function domain(values: number[]) {
  const [lo = 0, hi = 1] = extent(values)
  const pad = lo === hi ? Math.abs(lo) * 0.04 || 0.5 : 0
  return [lo - pad, hi + pad]
}
export function plot(s: Snapshot, width = 800, height = 390, dark = false, printing = true) {
  const r = s.recipe,
    n = s.stats,
    h = n.histogram
  const cat = r.view === 'Categories',
    group = r.view === 'Groups',
    rel = r.view === 'Relationship'
  const box = group || (!cat && !rel && r.chart === 'Box plot'),
    ecdf = !cat && !group && !rel && r.chart === 'ECDF'
  const small = width < 470
  const ink = dark ? '#dce5f3' : '#4e5d73',
    muted = dark ? '#aebbd0' : '#59687f',
    grid = dark ? '#354156' : '#e2e7ef'
  const blue = dark ? '#699efc' : '#3979e4',
    mean = dark ? '#ffba78' : '#e07525',
    median = dark ? '#38d8c5' : '#007e78'
  const palette = dark
    ? [blue, '#4ec9b6', '#b19af6', '#f6b96b', '#89bad4', '#e09cc5', '#a6c482', '#b2bcd4']
    : [blue, '#16887d', '#8462c9', '#c47b2a', '#4385a7', '#ad548d', '#608333', '#63718d']
  const categorical = (v: string) => palette[s.colors.get(v) ?? 7]
  const xLabel = cat ? 'Frequency' : r.columns[r.x]?.name || ''
  const yLabel = rel ? r.columns[r.y]?.name : ecdf ? 'Cumulative share' : 'Frequency'
  const left = cat || group ? Math.min(width * 0.29, 132) : box ? 20 : rel ? 74 : 52
  const top = box || cat ? 10 : 24,
    right = width - 23,
    bottom = height - 56
  const w = right - left,
    bh = bottom - top
  const parts: string[] = []
  const line = (a: number, b: number, c: number, d: number, color = grid, dash = '', sw = 1) =>
    parts.push(
      '<line x1="' +
        a +
        '" y1="' +
        b +
        '" x2="' +
        c +
        '" y2="' +
        d +
        '" stroke="' +
        color +
        '" stroke-width="' +
        sw +
        '"' +
        (dash ? ' stroke-dasharray="' + dash + '"' : '') +
        '/>',
    )
  function text(
    x: number,
    y: number,
    t: string | number,
    anchor = 'middle',
    color = muted,
    size = 12,
    weight = 400,
    angle = 0,
  ) {
    parts.push(
      '<text x="' +
        x +
        '" y="' +
        y +
        '" text-anchor="' +
        anchor +
        '" fill="' +
        color +
        '" font-size="' +
        size +
        '" font-weight="' +
        weight +
        '"' +
        (angle ? ' transform="rotate(' + angle + ' ' + x + ' ' + y + ')"' : '') +
        '>' +
        esc(t) +
        '</text>',
    )
  }
  function attrs(label: string) {
    return printing ? '' : ' data-tip="' + esc(label) + '"'
  }
  const rect = (x: number, y: number, bw: number, bh: number, fill: string, label: string, radius = 3) =>
    parts.push(
      '<rect x="' +
        x +
        '" y="' +
        y +
        '" width="' +
        bw +
        '" height="' +
        bh +
        '" rx="' +
        radius +
        '" fill="' +
        fill +
        '"' +
        attrs(label) +
        '/>',
    )
  function circle(x: number, y: number, label: string, color = blue, size = 3.8) {
    parts.push(
      '<circle cx="' +
        x +
        '" cy="' +
        y +
        '" r="' +
        size +
        '" fill="' +
        color +
        '" opacity="0.72"' +
        attrs(label) +
        '/>',
    )
  }
  const desc =
    chartName(r) +
    ' of ' +
    analysisTitle(r) +
    ' · ' +
    s.counts.valid +
    ' valid, ' +
    s.counts.missing +
    ' missing, ' +
    s.counts.invalid +
    ' invalid'
  const freq = s.freq.rows.slice(0, 12)
  const x = scaleLinear()
    .range([left, right])
    .domain(
      cat
        ? [0, freq[0]?.count || 1]
        : rel
          ? domain(s.scatter.map((p) => p.x))
          : domain([n.min ?? 0, n.max ?? 1]),
    )
  const xTicks = Math.max(3, Math.floor(w / (small ? 64 : 68)))
  if (cat || rel || box || ecdf) x.nice(xTicks)
  const y = scaleLinear()
    .range([bottom, top])
    .domain(rel ? domain(s.scatter.map((p) => p.y)) : ecdf ? [0, 1] : [0, Math.max(1, ...h.counts)])
    .nice(5)
  if (!box && !cat) {
    for (const t of y.ticks(5)) {
      if (!rel && !ecdf && !Number.isInteger(t)) continue
      line(left, y(t), right, y(t), grid, t === 0 ? '' : '4 4')
      text(left - 12, y(t) + 4, ecdf ? Math.round(t * 100) + '%' : f(t), 'end')
    }
    if (rel) text(15, top + bh / 2, trim(yLabel, Math.floor(bh / 7)), 'middle', ink, 12, 500, -90)
    else text(left, 11, yLabel, 'start', ink, 12, 500)
  }
  const ts = x.ticks(xTicks).filter((t) => !cat || Number.isInteger(t))
  let end = -Infinity
  for (const t of ts) {
    const label = f(t)
    const half = label.length * 3.65
    if (x(t) - half < end + 8 || x(t) + half > width - 2) continue
    end = x(t) + half
    if (box || cat) line(x(t), top, x(t), bottom, grid, '3 4')
    text(x(t), bottom + 22, label)
  }
  line(left, bottom, right, bottom, dark ? '#5f7088' : '#bdc7d6')
  text(left + w / 2, height - 5, trim(xLabel, Math.floor((w + 20) / 7)), 'middle', ink, 13, 500)
  if (cat) {
    freq.forEach((row, i) => {
      const slot = bh / freq.length,
        cy = top + slot * (i + 0.5),
        ht = Math.min(44, slot * 0.62)
      text(left - 10, cy + 4, trim(row.value, Math.floor((left - 10) / 7)), 'end')
      rect(
        left,
        cy - ht / 2,
        x(row.count) - left,
        ht,
        categorical(row.value),
        row.value + ' · ' + row.count + ' (' + fmt(row.percentValid, 1) + '%)',
      )
    })
  } else if (box) {
    const rows = group ? s.groups.slice(0, 10) : [{ name: xLabel, stats: n }]
    rows.forEach(({ name, stats: v }, i) => {
      const slot = bh / rows.length,
        cy = top + slot * (i + 0.5),
        d = Math.min(38, slot * 0.31)
      if (group) text(left - 12, cy + 4, trim(name, Math.floor((left - 12) / 7)), 'end')
      if (v.median == null) {
        text(left + 8, cy + 4, 'No valid values', 'start')
        return
      }
      const [a, b, m, c, e] = [v.lowerWhisker, v.q1, v.median, v.q3, v.upperWhisker].map((q) => x(q!))
      const color = dark ? '#b8d1ff' : '#245db2'
      line(a, cy, e, cy, color, '', 1.6)
      for (const p of [a, e]) line(p, cy - d * 0.65, p, cy + d * 0.65, color, '', 1.8)
      const fill = group ? categorical(name) : blue
      rect(
        b,
        cy - d,
        Math.max(2, c - b),
        d * 2,
        fill,
        name + ' · Q1 ' + f(v.q1!) + ' · Median ' + f(v.median) + ' · Q3 ' + f(v.q3!),
      )
      line(m, cy - d, m, cy + d, c - b < 6 ? color : '#ffffff', '', 2.5)
      const last = [-Infinity, -Infinity]
      if (!group)
        for (const [i, p] of [a, b, m, c, e].entries()) {
          const value = [v.lowerWhisker, v.q1, v.median, v.q3, v.upperWhisker][i]
          const label = f(value!),
            half = label.length * 3.9
          if ((!small || i % 2 === 0) && p - half >= last[i % 2] + 6 && p - half >= 0 && p + half < width) {
            text(p, cy + (i % 2 ? d + 24 : -d - 14), label)
            last[i % 2] = p + half
          }
        }
      for (const o of new Set(v.outliers)) circle(x(o), cy, 'Potential outlier · ' + f(o), mean, 3)
    })
  } else if (rel) {
    for (const p of s.scatter) circle(x(p.x), y(p.y), 'Row ' + p.row + ' · ' + f(p.x) + ', ' + f(p.y))
  } else if (ecdf) {
    let d = 'M' + left + ' ' + bottom
    for (const e of s.ecdf) d += 'H' + x(e.value) + 'V' + y(e.fraction)
    parts.push('<path d="' + d + 'H' + right + '" fill="none" stroke="' + blue + '" stroke-width="2.5"/>')
    for (const e of s.ecdf)
      circle(x(e.value), y(e.fraction), f(e.value) + ' · ' + fmt(e.fraction * 100, 1) + '%', blue, 2.2)
  } else {
    const size = w / h.counts.length,
      gap = Math.min(3.5, size * 0.12)
    h.counts.forEach((v, i) => {
      if (!v) return
      const a = h.edges[0] === h.edges.at(-1) ? left + w * 0.45 : x(h.edges[i]) + gap / 2,
        b = h.edges[0] === h.edges.at(-1) ? w * 0.1 : Math.max(0.5, x(h.edges[i + 1]) - x(h.edges[i]) - gap),
        ty = y(v),
        radius = Math.min(3, b / 3, (bottom - ty) / 2)
      const title =
        '[' +
        f(h.edges[i]) +
        ', ' +
        f(h.edges[i + 1]) +
        (i + 1 === h.counts.length ? ']' : ')') +
        ' · ' +
        v +
        ' observations'
      parts.push(
        '<path d="M' +
          a +
          ' ' +
          bottom +
          ' V' +
          (ty + radius) +
          ' q0 ' +
          -radius +
          ' ' +
          radius +
          ' ' +
          -radius +
          ' h' +
          (b - radius * 2) +
          ' q' +
          radius +
          ' 0 ' +
          radius +
          ' ' +
          radius +
          ' V' +
          bottom +
          ' Z" fill="' +
          blue +
          '"' +
          attrs(title) +
          '/>',
      )
    })
  }
  if (!box && !cat && !rel) {
    for (const [label, enabled, val, color] of [
      ['Mean', r.mean, n.mean, mean],
      ['Median', r.median, n.median, median],
    ] as const) {
      if (!enabled || val === null) continue
      const dash = label === 'Mean' ? '7 4' : '3 3'
      line(x(val), top, x(val), bottom, dark ? '#172334' : '#ffffff', dash, 3.5)
      line(x(val), top, x(val), bottom, color, dash, 2)
      if (printing)
        text(
          label === 'Mean' ? right : right - 165,
          12,
          label + ' ' + fmt(val, r.prec),
          'end',
          color,
          12,
          600,
        )
    }
  }
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    width +
    '" height="' +
    height +
    '" viewBox="0 0 ' +
    width +
    ' ' +
    height +
    '" role="img" aria-label="' +
    esc(desc) +
    '" font-family="Inter Variable, Arial, sans-serif"><desc>' +
    esc(desc) +
    '</desc>' +
    parts.join('') +
    '</svg>'
  )
}
