import { useEffect, useState, useRef } from 'react'
import { parse, type Parsed } from './import'
import { createProject, type DocumentData, type Project, uid } from './model'
import { examples, example } from './samples'
import * as store from './storageClient'
import type { Snapshot } from './analysis'
import { download } from './download'

export async function sampleProject(index: number): Promise<DocumentData> {
  const source = example(index),
    data = parse(source, { header: true, delimiter: ',' })
  const project = await createProject(examples[index].name + '.csv', source, data, index)
  return { source, project, data, rev: 0 }
}
export function useProject(notify: (s: string) => void) {
  const [doc, setDoc] = useState<DocumentData>()
  const [saving, setSaving] = useState(false),
    [failure, setFailure] = useState('')
  const [restoreId, restore] = useState('')
  const [library, setLibrary] = useState<Awaited<ReturnType<typeof store.list>>>([])
  const live = useRef<DocumentData | undefined>(undefined)
  const pending = useRef(Promise.resolve())
  const generation = useRef(0)
  async function reloadLibrary() {
    setLibrary(await store.list())
  }
  function queue(d: DocumentData) {
    const turn = generation.current
    setSaving(true)
    pending.current = pending.current.then(async () => {
      if (turn !== generation.current || d !== live.current) return
      try {
        const rev = await store.save(d.project, d.source, d.rev)
        if (turn !== generation.current) return
        if (live.current) live.current.rev = rev
        setFailure('')
        try {
          localStorage.setItem('statlens.active', d.project.id)
        } catch {}
        await reloadLibrary()
      } catch (err) {
        if (turn === generation.current) setFailure((err as Error).message)
      } finally {
        if (turn === generation.current && d === live.current) setSaving(false)
      }
    })
  }
  function load(d: DocumentData) {
    generation.current++
    live.current = d
    setDoc(d)
    setFailure('')
    restore('')
    setSaving(false)
    if (d.rev === 0) queue(d)
    else {
      try {
        localStorage.setItem('statlens.active', d.project.id)
      } catch {}
    }
  }
  function update(p: Project) {
    if (!live.current || p.id !== live.current.project.id) return
    const d = { ...live.current, project: p }
    live.current = d
    setDoc(d)
    queue(d)
  }
  useEffect(() => {
    let ok = true
    async function init() {
      let active = ''
      try {
        const entries = await store.list()
        if (!ok) return
        setLibrary(entries)
        try {
          active = localStorage.getItem('statlens.active') || ''
        } catch {}
        if (!entries.some((e) => e.id === active)) active = entries[0]?.id || ''
        const opened = active ? await store.open(active) : await sampleProject(0)
        if (ok) load(opened)
      } catch (e) {
        if (!ok) return
        const demo = await sampleProject(0)
        if (!ok) return
        if (active) {
          live.current = demo
          setDoc(demo)
          restore(active)
        } else load(demo)
        setFailure((e as Error).message)
      }
    }
    init()
    return () => {
      ok = false
    }
  }, [])
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (saving || failure) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [saving, failure])
  async function open(id: string, previous = false) {
    await pending.current
    try {
      let d = await store.open(id, previous)
      if (previous) {
        d = { ...d, rev: 0, project: { ...d.project, id: uid(), name: d.project.name + ' (recovered)' } }
        notify('Recovered as a new project')
      }
      load(d)
    } catch (e) {
      restore(id)
      throw e
    }
  }
  async function remove(id: string) {
    await pending.current
    const item = (await store.list()).find((e) => e.id === id)
    if (!item) return
    const rev = id === live.current?.project.id ? live.current.rev : library.find((e) => e.id === id)?.rev
    if (!rev || rev !== item.rev) throw new store.Conflict()
    await store.remove(id, rev)
    const entries = await store.list()
    setLibrary(entries)
    if (id === live.current?.project.id)
      load(entries.length ? await store.open(entries[0].id) : await sampleProject(0))
  }
  async function projectFile(file: File) {
    if (file.size > store.MAX_PROJECT_BYTES) throw new Error('Project exceeds the 56 MiB file limit.')
    const input = await store.unpack(new Uint8Array(await file.arrayBuffer()))
    await pending.current
    load(input)
  }
  async function imported(name: string, source: Uint8Array, data: Parsed) {
    const project = await createProject(name.replace(/[/\\:\x00-\x1f]/g, '_'), source, data)
    await pending.current
    load({ project, source, data, rev: 0 })
  }
  async function copy(name: string) {
    if (!live.current) return
    const d = live.current
    await pending.current
    load({ ...d, project: { ...d.project, name, id: uid() }, rev: 0 })
  }
  async function sample(index: number) {
    await pending.current
    load(await sampleProject(index))
  }
  async function exportProject() {
    if (!doc) return
    download(await store.portable(doc.project, doc.source), doc.project.name + '.statlens')
  }
  return {
    doc,
    saving,
    failure,
    restoreId,
    library,
    update,
    open,
    copy,
    remove,
    projectFile,
    imported,
    sample,
    exportProject,
    reloadLibrary,
    retry: () => {
      if (doc) queue(doc)
    },
  }
}

export function useSnapshots(doc: DocumentData | undefined, report: boolean) {
  const [nonce, retry] = useState(0)
  const [job, change] = useState<{ key: string; results?: Snapshot[]; error?: string }>({ key: '' })
  const worker = useRef<Worker | null>(null)
  const recipes = doc
    ? report
      ? doc.project.report.items.flatMap((i) => (i.recipe ? [i.recipe] : []))
      : [doc.project.recipe]
    : []
  const key = doc ? doc.project.id + ':' + report + ':' + nonce + ':' + JSON.stringify(recipes) : ''
  useEffect(() => {
    if (!key || !doc) return
    if (!recipes.length) {
      change({ key, results: [] })
      return
    }
    const w = new Worker(new URL('./analysis.worker.ts', import.meta.url))
    worker.current = w
    w.onmessage = ({ data }) => {
      if (worker.current === w) change({ key, ...data })
      w.terminate()
    }
    w.onerror = (e) => {
      if (worker.current === w) change({ key, error: e.message || 'Unable to start the analysis worker.' })
      w.terminate()
    }
    w.postMessage({ source: doc.data, recipes, hash: doc.project.hash, report })
    return () => {
      worker.current = null
      w.terminate()
    }
  }, [key])
  function cancel() {
    worker.current?.terminate()
    worker.current = null
    change({ key, error: 'Analysis cancelled.' })
  }
  return { ...(job.key === key ? job : {}), cancel, retry: () => retry((n) => n + 1) }
}
