import * as storage from './storage'

type Operation = 'list' | 'open' | 'save' | 'remove' | 'portable' | 'unpack'
export type StorageRequest = {
  [K in Operation]: { operation: K; args: Parameters<(typeof storage)[K]> }
}[Operation]

export type StorageResponse<T> = { ok: true; value: T } | { ok: false; name: string; message: string }

function execute(request: StorageRequest) {
  switch (request.operation) {
    case 'list':
      return storage.list(...request.args)
    case 'open':
      return storage.open(...request.args)
    case 'save':
      return storage.save(...request.args)
    case 'remove':
      return storage.remove(...request.args)
    case 'portable':
      return storage.portable(...request.args)
    case 'unpack':
      return storage.unpack(...request.args)
  }
}

self.onmessage = async ({ data }: MessageEvent<StorageRequest>) => {
  try {
    const value = await execute(data)
    // The worker owns these fresh bytes after unpacking or reading IndexedDB.
    // Transfer them directly. No worker operation needs them after the reply.
    const transfer =
      value && typeof value === 'object' && 'source' in value && value.source.buffer instanceof ArrayBuffer
        ? [value.source.buffer]
        : []
    self.postMessage({ ok: true, value }, { transfer })
  } catch (error) {
    const failure: StorageResponse<never> = {
      ok: false,
      name: error instanceof Error ? error.name : 'Error',
      message: error instanceof Error ? error.message : 'Unable to process the project.',
    }
    self.postMessage(failure)
  }
}

self.onmessageerror = () => {
  self.postMessage({ ok: false, name: 'DataCloneError', message: 'Unable to read the storage request.' })
}
