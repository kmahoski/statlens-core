// Run with npx tsx Scripts/bench-stats.ts. No file or network I/O.
import { cpus, release, arch, platform } from 'node:os'
import { performance } from 'node:perf_hooks'
import { frequencies, numeric, pearson } from '../src/stats'

const size = 100_000
let seed = 0x5e71
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 2 ** 32
}
function measure<T>(run: () => T) {
  const start = performance.now()
  const value = run()
  return { value, ms: +(performance.now() - start).toFixed(1) }
}
const data = measure(() => {
  const numbers = Array.from({ length: 10 }, () => Array.from({ length: size }, () => random() * 100))
  const labels = Array.from({ length: 20 }, (_, i) => 'Group ' + i)
  const groups = Array.from({ length: 10 }, () =>
    Array.from({ length: size }, () => labels[Math.floor(random() * 20)]),
  )
  return { numbers, groups }
})
const { numbers, groups } = data.value
const summaries = measure(() => numbers.map((values) => numeric(values, [0.05, 0.95])))
const tables = measure(() => groups.map((values) => frequencies(values)))
const correlation = measure(() => pearson(numbers[0].map((x, i) => ({ x, y: numbers[1][i] }))))
if (
  summaries.value.some((s) => s.count !== size || s.histogram.counts.reduce((a, b) => a + b) !== size) ||
  tables.value.some((f) => f.count !== size) ||
  correlation.value.count !== size
)
  throw Error('Observation count mismatch')

console.log(
  JSON.stringify(
    {
      system: [platform(), release(), arch(), cpus()[0].model, process.version].join(' '),
      rows: size,
      numericColumns: numbers.length,
      categoryColumns: groups.length,
      generationMs: data.ms,
      numericMs: summaries.ms,
      frequenciesMs: tables.ms,
      onePearsonWithPairAllocationMs: correlation.ms,
      processPeakRssMiB: +(process.resourceUsage().maxRSS / 1024).toFixed(1),
    },
    null,
    2,
  ),
)
