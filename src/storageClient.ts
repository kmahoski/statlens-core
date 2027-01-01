import { Conflict } from './storage'
import type * as storage from './storage'
import type { StorageRequest, StorageResponse } from './storage.worker'

export { Conflict, MAX_PROJECT_BYTES } from './storage'

// One lazily started worker per tab. Serializing the entire request, including
// validation, ensures reads cannot run ahead of a save awaiting its checksum.
let worker: Worker | undefined
let pending = Promise.resolve()

function send<T>(request: StorageRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const current = (worker ??= new Worker(new URL('./storage.worker.ts', import.meta.url)))
    const reset = (message: string) => {
      current.terminate()
      if (worker === current) worker = undefined
      // Do not retry an ambiguous write. The next call starts a fresh worker.
      reject(new Error(message))
    }
    current.onerror = (event) => reset(event.message || 'Unable to start project storage.')
    current.onmessageerror = () => reset('Unable to read the storage response.')
    current.onmessage = ({ data }: MessageEvent<StorageResponse<T>>) => {
      if (data.ok) resolve(data.value)
      else if (data.name === 'Conflict') reject(new Conflict())
      else reject(Object.assign(new Error(data.message), { name: data.name }))
    }
    // The active project keeps its source buffer across saves and exports.
    current.postMessage(request)
  })
}

function enqueue<T>(request: StorageRequest): Promise<T> {
  const result = pending.then(() => send<T>(request))
  // A failed request must not prevent recovery or later saves.
  pending = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

export const list: typeof storage.list = (...args) => enqueue({ operation: 'list', args })
export const open: typeof storage.open = (...args) => enqueue({ operation: 'open', args })
export const save: typeof storage.save = (...args) => enqueue({ operation: 'save', args })
export const remove: typeof storage.remove = (...args) => enqueue({ operation: 'remove', args })
export const portable: typeof storage.portable = (...args) => enqueue({ operation: 'portable', args })
export const unpack: typeof storage.unpack = (...args) => enqueue({ operation: 'unpack', args })
