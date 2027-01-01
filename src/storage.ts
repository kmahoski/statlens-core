import { MAX_BYTES, parse, type Parsed } from './import'
import { canonical, digest, projectSchema, uid, type DocumentData, type Project } from './model'

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
const magic = 'STATLENS'
const headerSize = 81
const maxManifest = 8 * 1024 * 1024
export const MAX_PROJECT_BYTES = headerSize + maxManifest + MAX_BYTES

type Manifest = { bytes: Uint8Array; checksum: string }
type Shape = { originals: string[]; rows: number }
type Entry = { id: string; name: string; rev: number; updated: number }
type Metadata = Entry & { hash: string; shape: Shape; settings: string }
const stores = ['catalog', 'source', 'current', 'previous'] as const

export class Conflict extends Error {
  constructor() {
    super('The saved project changed in another window. Reopen it or save your changes as a copy.')
    this.name = 'Conflict'
  }
}

function validateId(id: string) {
  if (!/^[a-f0-9]{32}$/.test(id)) throw new Error('Invalid project ID.')
}

function validateProject(input: unknown) {
  if (input && typeof input === 'object' && 'format' in input && input.format !== 1) {
    throw new Error('Unsupported project format. Open this file with a compatible version of StatLens.')
  }
  const checked = projectSchema.safeParse(input)
  if (!checked.success)
    throw new Error('Invalid project manifest at ' + checked.error.issues[0].path.join('.') + '.')
  const project = checked.data
  if (
    !project.source ||
    /[/\\\x00-\x1F]/.test(project.source) ||
    /^([a-z]:|\.{1,2}$)/i.test(project.source)
  ) {
    throw new Error('A source label must be a file name without a path.')
  }
  const ids = [project.id, ...project.lenses.map((l) => l.id), ...project.report.items.map((item) => item.id)]
  if (new Set(ids).size !== ids.length) throw new Error('Duplicate project, lens or report block IDs.')
  return project
}

function shapeOf(data: Parsed): Shape {
  return { originals: data.columns.map((c) => c.original), rows: data.rows.length }
}

function references(project: Project, shape: Shape) {
  const recipes = [project.recipe, ...project.lenses.map((l) => l.recipe)]
  for (const item of project.report.items) {
    if (item.recipe) recipes.push(item.recipe)
    else if (item.type === 'chart' || item.type === 'table')
      throw new Error('A report block is missing its recipe.')
  }
  for (const recipe of recipes) {
    const width = shape.originals.length
    if (
      recipe.columns.length !== width ||
      recipe.columns.some((col, i) => col.id !== 'c' + (i + 1) || col.original !== shape.originals[i]) ||
      [recipe.x, recipe.y, recipe.cat, recipe.by].some((i) => i >= width) ||
      recipe.filters.some((filter) => filter.field >= width)
    ) {
      throw new Error('A recipe references a column that does not match this source.')
    }
    if (
      [recipe.x, recipe.y].some((i) => i >= 0 && recipe.columns[i].kind !== 'numeric') ||
      (recipe.cat >= 0 && recipe.columns[recipe.cat].kind === 'numeric') ||
      (recipe.by >= 0 && !['categorical', 'boolean'].includes(recipe.columns[recipe.by].kind)) ||
      (recipe.view === 'Relationship' && recipe.x >= 0 && recipe.x === recipe.y)
    ) {
      throw new Error('A recipe selects incompatible column types or axes.')
    }
    if (recipe.excluded.some((i) => i >= shape.rows))
      throw new Error('A recipe references a missing source row.')
  }
}

function copySource(source: Uint8Array) {
  if (!source.length || source.length > MAX_BYTES)
    throw new Error('Invalid source size. The limit is 48 MiB.')
  return new Uint8Array(source)
}

async function checkSource(project: Project, source: Uint8Array) {
  if (!source?.length || source.length > MAX_BYTES || (await digest(source)) !== project.hash) {
    throw new Error('Source checksum mismatch. The source is missing or damaged.')
  }
}

async function encodeManifest(project: Project): Promise<Manifest> {
  const bytes = encoder.encode(JSON.stringify(project))
  if (bytes.length > maxManifest)
    throw new Error('Project settings exceed 8 MiB. Reduce report blocks or saved lenses.')
  return { bytes, checksum: await digest(bytes) }
}

async function decodeManifest(manifest: Manifest) {
  if (
    !manifest?.bytes?.length ||
    manifest.bytes.length > maxManifest ||
    (await digest(manifest.bytes)) !== manifest.checksum
  ) {
    throw new Error('Project manifest checksum mismatch. The saved settings may be damaged.')
  }
  let value: unknown
  try {
    value = JSON.parse(decoder.decode(manifest.bytes))
  } catch {
    throw new Error('Project manifest is not valid UTF-8 JSON.')
  }
  return validateProject(value)
}

async function usableBackup(entry: Metadata, prior: Manifest) {
  try {
    const project = await decodeManifest(prior)
    if (
      project.id !== entry.id ||
      project.hash !== entry.hash ||
      canonical(project.settings) !== entry.settings
    )
      return
    references(project, entry.shape)
    return prior
  } catch {
    // Preserve the previous recovery copy if the current manifest is damaged.
    return
  }
}

function restore(project: Project, source: Uint8Array, rev: number): DocumentData {
  const data = parse(source, project.settings)
  references(project, shapeOf(data))
  return { project, data, source, rev }
}

export async function portable(input: Project, source: Uint8Array): Promise<Blob> {
  const project = validateProject(input)
  const raw = copySource(source)
  await checkSource(project, raw)
  restore(project, raw, 0)
  const manifest = await encodeManifest(project)
  const header = new Uint8Array(headerSize)
  const view = new DataView(header.buffer)
  header.set(encoder.encode(magic))
  view.setUint8(8, 1)
  view.setUint32(9, manifest.bytes.length, true)
  view.setUint32(13, raw.length, true)
  header.set(encoder.encode(manifest.checksum), 17)
  return new Blob([header, manifest.bytes.slice(), raw], { type: 'application/octet-stream' })
}

export async function unpack(bytes: Uint8Array): Promise<DocumentData> {
  if (
    bytes.length < headerSize ||
    bytes.length > MAX_PROJECT_BYTES ||
    !encoder.encode(magic).every((b, i) => b === bytes[i])
  )
    throw new Error('Invalid StatLens file or file size.')
  const header = new DataView(bytes.buffer, bytes.byteOffset, headerSize)
  if (header.getUint8(8) !== 1)
    throw new Error('Unsupported StatLens file version. The original file was left unchanged.')
  const length = header.getUint32(9, true),
    sourceSize = header.getUint32(13, true)
  if (
    !length ||
    length > maxManifest ||
    !sourceSize ||
    sourceSize > MAX_BYTES ||
    headerSize + length + sourceSize !== bytes.length
  )
    throw new Error('Invalid project lengths or truncated file.')
  const raw = copySource(bytes.subarray(headerSize + length))
  const project = await decodeManifest({
    checksum: decoder.decode(bytes.subarray(17, headerSize)),
    bytes: new Uint8Array(bytes.subarray(headerSize, headerSize + length)),
  })
  await checkSource(project, raw)
  return restore({ ...project, id: uid() }, raw, 0)
}

function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function database<T>(operation: (db: IDBDatabase) => Promise<T>) {
  if (!globalThis.indexedDB)
    throw new Error('Browser storage is unavailable. Export a project file to keep your work.')
  const request = indexedDB.open('statlens', 1)
  request.onupgradeneeded = () => {
    for (const store of stores) request.result.createObjectStore(store)
  }
  const db = await result(request)
  db.onversionchange = () => db.close()
  try {
    return await operation(db)
  } finally {
    db.close()
  }
}

export function list(): Promise<Entry[]> {
  return database(async (db) => {
    const entries: Metadata[] = await result(db.transaction('catalog').objectStore('catalog').getAll())
    return entries
      .map(({ id, name, rev, updated }) => ({ id, name, rev, updated }))
      .sort((a, b) => b.updated - a.updated)
  })
}

export async function open(id: string, previous = false): Promise<DocumentData> {
  validateId(id)
  const [entry, state, source]: [Metadata, Manifest, Uint8Array] = await database((db) => {
    const version = previous ? 'previous' : 'current'
    const tx = db.transaction(['catalog', version, 'source'])
    return Promise.all([
      result(tx.objectStore('catalog').get(id)),
      result(tx.objectStore(version).get(id)),
      result(tx.objectStore('source').get(id)),
    ])
  })
  if (!entry) throw new Error('This project is no longer in the library.')
  if (!state && previous) throw new Error('No previous revision is available.')
  const project = await decodeManifest(state)
  if (project.id !== id || project.hash !== entry.hash)
    throw new Error('Project identity does not match its library entry.')
  await checkSource(project, source)
  // A recovery save must compare against the latest revision, not the old one.
  return restore(project, source, entry.rev)
}

// Check the expected revision inside the same read/write transaction as all
// writes. Never await a hash, network task or timer with a live transaction.
function mutate(id: string, rev: number, apply: (tx: IDBTransaction) => void) {
  return database(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction([...stores], 'readwrite')
        let failure: unknown
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(failure ?? tx.error ?? new Error('Project save was interrupted.'))
        const request = tx.objectStore('catalog').get(id)
        request.onsuccess = () => {
          try {
            if ((request.result?.rev ?? 0) !== rev) throw new Conflict()
            apply(tx)
          } catch (error) {
            failure = error
            tx.abort()
          }
        }
      }),
  )
}

export async function save(input: Project, source: Uint8Array, rev: number): Promise<number> {
  const project = validateProject(input)
  const { id, hash, name } = project
  const raw = copySource(source)
  const settings = canonical(project.settings)
  const [manifest] = await Promise.all([encodeManifest(project), checkSource(project, raw)])
  let shape: Shape
  let backup: Manifest | undefined
  if (rev === 0) {
    shape = shapeOf(parse(raw, project.settings))
  } else {
    const [entry, prior]: [Metadata, Manifest] = await database((db) => {
      const tx = db.transaction(['catalog', 'current'])
      return Promise.all([
        result(tx.objectStore('catalog').get(id)),
        result(tx.objectStore('current').get(id)),
      ])
    })
    if (!entry || entry.rev !== rev) throw new Conflict()
    if (entry.hash !== hash) throw new Error('Source bytes cannot change. Create a new project instead.')
    shape = entry.settings === settings ? entry.shape : shapeOf(parse(raw, project.settings))
    backup = await usableBackup(entry, prior)
  }
  references(project, shape)
  const next: Metadata = { id, hash, name, shape, settings, rev: rev + 1, updated: Date.now() }
  await mutate(id, rev, (tx) => {
    if (!rev) tx.objectStore('source').add(raw, id)
    if (backup) tx.objectStore('previous').put(backup, id)
    tx.objectStore('current').put(manifest, id)
    tx.objectStore('catalog').put(next, id)
  })
  return next.rev
}

export async function remove(id: string, rev: number): Promise<void> {
  validateId(id)
  if (!rev) throw new Conflict()
  await mutate(id, rev, (tx) => {
    for (const store of stores) tx.objectStore(store).delete(id)
  })
}
