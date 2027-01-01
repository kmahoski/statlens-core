import { analyze, type Snapshot } from './analysis'
import type { Parsed } from './import'
import { canonical, type Recipe } from './model'

self.onmessage = async ({
  data,
}: {
  data: { source: Parsed; recipes: Recipe[]; hash: string; report: boolean }
}) => {
  try {
    const results = []
    // A chart and the corresponding table share one immutable result.
    const seen = new Map<string, Snapshot>()
    for (const r of data.recipes) {
      const key = canonical(r)
      const result = seen.get(key) ?? (await analyze(data.source, r, data.hash, !data.report))
      seen.set(key, result)
      results.push(result)
    }
    self.postMessage({ results })
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : 'Unable to analyze these values.' })
  }
}
