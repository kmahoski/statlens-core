import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { analyze, summaryTable } from './analysis'
import { csv } from './exports'
import { parse } from './import'
import { createProject, digest, uid } from './model'
import { Conflict, list, open, portable, remove, save, unpack } from './storage'

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const source = encoder.encode('\uFEFFValue,Group\r\n1,A\r\n2,B\r\n,A\r\nbad,B\r\n3,\r\n')
const fixture = () => createProject('Métriques.csv', source, parse(source))
beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('library transactions', () => {
  it('persists a recipe, reproduces the analysis on reopening and exports the same measurements', async () => {
    const project = await fixture()
    project.recipe.bins = 2
    project.recipe.columns[0].name = 'Reading'
    project.lenses.push({
      id: uid(),
      name: 'Reading by group',
      recipe: { ...project.recipe, view: 'Groups' },
    })
    const snapshot = await analyze(parse(source), project.recipe, project.hash)
    expect(snapshot.counts).toEqual({
      source: 5,
      excluded: 0,
      considered: 5,
      valid: 3,
      missing: 1,
      invalid: 1,
    })
    expect(snapshot.stats.mean).toBe(2)
    const rev = await save(project, source, 0)
    expect(rev).toBe(1)
    expect(await list()).toEqual([{ id: project.id, name: project.name, rev, updated: expect.any(Number) }])
    const doc = await open(project.id)
    expect(doc.project).toEqual(project)
    expect(doc.source).toEqual(source)
    const replay = await analyze(doc.data, doc.project.recipe, doc.project.hash)
    expect(replay.id).toBe(snapshot.id)
    expect(replay.stats).toEqual(snapshot.stats)
    expect(replay.stats.histogram).toMatchObject({ edges: [1, 2, 3], counts: [1, 2] })
    const group = await analyze(doc.data, doc.project.lenses[0].recipe, doc.project.hash)
    expect(group.groups.map((g) => [g.name, g.stats.mean, g.missing, g.invalid])).toEqual([
      ['A', 1, 1, 0],
      ['B', 2, 0, 1],
      ['[Missing group]', 3, 0, 0],
    ])
    const table = summaryTable(replay)
    expect(table).toEqual(summaryTable(snapshot))
    expect(await csv(table, false).text()).toContain('"Mean",2,""')
    await expect(open(project.id, true)).rejects.toThrow(/previous/)
  })

  it('serializes competing edits, blocks stale saves and deletes all revisions atomically', async () => {
    const p = await fixture()
    await save(p, source, 0)
    await expect(save(p, source, 0)).rejects.toBeInstanceOf(Conflict)
    const race = await Promise.allSettled(['A', 'B'].map((name) => save({ ...p, name }, source, 1)))
    expect(race.filter((v) => v.status === 'fulfilled')).toHaveLength(1)
    expect(race.find((v) => v.status === 'rejected')?.reason).toBeInstanceOf(Conflict)
    expect((await open(p.id)).rev).toBe(2)
    expect((await open(p.id, true)).project).toEqual(p)
    await expect(remove(p.id, 1)).rejects.toBeInstanceOf(Conflict)
    await remove(p.id, 2)
    expect(await list()).toEqual([])
    await expect(open(p.id, true)).rejects.toThrow(/no longer/)
    await expect(save(p, source, 2)).rejects.toBeInstanceOf(Conflict)
  })

  it('rolls back every pending write if the final library update fails', async () => {
    const p = await fixture()
    await save(p, source, 0)
    await save({ ...p, name: 'Version 2' }, source, 1)
    const original = IDBObjectStore.prototype.put
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      if (this.name === 'catalog') throw new DOMException('Injected quota failure', 'QuotaExceededError')
      return original.call(this, value, key)
    })
    await expect(save({ ...p, name: 'Interrupted' }, source, 2)).rejects.toThrow(/quota/)
    expect((await open(p.id)).project.name).toBe('Version 2')
    expect((await open(p.id, true)).project).toEqual(p)
    expect((await list())[0].rev).toBe(2)
  })

  it('can recover a corrupt current manifest without overwriting the last usable backup', async () => {
    const p = await fixture()
    await save(p, source, 0)
    await save({ ...p, name: 'Newer' }, source, 1)
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('statlens')
      request.onsuccess = () => {
        const tx = request.result.transaction('current', 'readwrite')
        tx.objectStore('current').put({ bytes: Uint8Array.of(1), checksum: 'damaged' }, p.id)
        tx.oncomplete = () => {
          request.result.close()
          resolve()
        }
        tx.onabort = () => reject(tx.error)
      }
    })
    await expect(open(p.id)).rejects.toThrow(/checksum/)
    const recovered = await open(p.id, true)
    expect(recovered.rev).toBe(2)
    expect(recovered.project).toEqual(p)
    await save({ ...recovered.project, name: 'Recovered' }, recovered.source, recovered.rev)
    expect((await open(p.id)).project.name).toBe('Recovered')
    expect((await open(p.id, true)).project).toEqual(p)
  })

  it('rejects source substitution, invalid references and unavailable storage', async () => {
    const p = await fixture()
    await save(p, source, 0)
    const other = encoder.encode('Value,Group\n5,A')
    await expect(save(p, other, 1)).rejects.toThrow(/checksum/)
    await expect(save({ ...p, hash: await digest(other) }, other, 1)).rejects.toThrow(/cannot change/)
    p.recipe.excluded = [5]
    await expect(save(p, source, 1)).rejects.toThrow(/source row/)
    expect((await open(p.id)).rev).toBe(1)
    vi.stubGlobal('indexedDB', undefined)
    await expect(list()).rejects.toThrow(/unavailable/)
    await expect(portable(await fixture(), source)).resolves.toBeInstanceOf(Blob)
  })
})

describe('portable StatLens files', () => {
  it('round-trips embedded bytes, Unicode and recipes under a new local identity without silently saving', async () => {
    const p = await fixture()
    p.report.items.push({ id: uid(), type: 'note', title: '备注', include: true, note: 'Café 🧪' })
    const bytes = new Uint8Array(await (await portable(p, source)).arrayBuffer())
    const padded = new Uint8Array(bytes.length + 5)
    padded.set(bytes, 5)
    const doc = await unpack(padded.subarray(5))
    expect(doc.rev).toBe(0)
    expect(doc.project.id).not.toBe(p.id)
    expect(doc.project).toEqual({ ...p, id: doc.project.id })
    expect(doc.source).toEqual(source)
    expect(doc.data).toEqual(parse(source))
    expect(await list()).toEqual([])
  })

  it('rejects invalid signatures, versions, sizes, checksum failures and trailing bytes', async () => {
    const bytes = new Uint8Array(await (await portable(await fixture(), source)).arrayBuffer())
    for (const [index, error] of [
      [0, /invalid/i],
      [8, /version/],
      [9, /lengths/],
      [81, /manifest checksum/],
      [bytes.length - 1, /Source checksum/],
    ] as const) {
      const bad = bytes.slice()
      bad[index] ^= 1
      await expect(unpack(bad)).rejects.toThrow(error)
    }
    await expect(unpack(bytes.slice(0, -1))).rejects.toThrow(/lengths/)
    await expect(unpack(new Uint8Array([...bytes, 0]))).rejects.toThrow(/lengths/)
    const huge = bytes.slice()
    new DataView(huge.buffer).setUint32(9, 0xffffffff, true)
    await expect(unpack(huge)).rejects.toThrow(/lengths/)
  })

  it('rejects unsupported schema versions even if the manifest checksum is valid', async () => {
    const bytes = new Uint8Array(await (await portable(await fixture(), source)).arrayBuffer())
    const manifest = bytes.subarray(81, bytes.length - source.length)
    manifest.set(encoder.encode(decoder.decode(manifest).replace('"format":1', '"format":2')))
    bytes.set(encoder.encode(await digest(manifest)), 17)
    await expect(unpack(bytes)).rejects.toThrow(/Unsupported project format/)
  })

  it('checks IDs, labels and cross-references inside all report blocks and lenses', async () => {
    const p = await fixture()
    await expect(open('../x')).rejects.toThrow(/ID/)
    await expect(portable({ ...p, source: '../data.csv' }, source)).rejects.toThrow(/path/)
    await expect(portable({ ...p, id: 'bad' }, source)).rejects.toThrow(/manifest/)
    const lens = { id: uid(), name: 'Bad', recipe: { ...p.recipe, x: 200 } }
    await expect(portable({ ...p, lenses: [lens] }, source)).rejects.toThrow(/column/)
    await expect(portable({ ...p, lenses: [lens, lens] }, source)).rejects.toThrow(/Duplicate/)
    p.report.items[1].recipe = { ...p.recipe, columns: p.recipe.columns.slice(1) }
    await expect(portable(p, source)).rejects.toThrow(/column/)
  })
})
