// The device-local offline store (Phase 8): one IndexedDB database for native app and PWA alike, no plugin.
// Version 2 adds `queue`, the offline changes waiting for upload (O3); version 3 `shopping`, the opened lists (#827).
// No cached connection: every call opens and closes its own, so `clear` and tests never wait on a stale handle.
export const OFFLINE_DB = 'foodly-offline'
export const OFFLINE_STORES = ['recipes', 'images', 'meta', 'queue', 'shopping'] as const
export type OfflineStoreName = (typeof OFFLINE_STORES)[number]

export function isOfflineStoreAvailable(): boolean {
  return typeof indexedDB !== 'undefined'
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB-Fehler'))
  })
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB-Fehler'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB abgebrochen'))
  })
}

// Another tab still holding an older version blocks the upgrade; without this the open would wait until that tab closes.
export class OfflineDbBlockedError extends Error {
  constructor() {
    super('In einem anderen Tab ist Foodly noch offen')
    this.name = 'OfflineDbBlockedError'
  }
}

function openOfflineDb(): Promise<IDBDatabase> {
  if (!isOfflineStoreAvailable()) return Promise.reject(new Error('Offline-Speicher nicht verfügbar'))
  const req = indexedDB.open(OFFLINE_DB, 3)
  req.onupgradeneeded = () => {
    for (const name of OFFLINE_STORES)
      if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name)
  }
  return new Promise((resolve, reject) => {
    let blocked = false
    req.onblocked = () => {
      blocked = true
      reject(new OfflineDbBlockedError())
    }
    req.onsuccess = () => {
      const db = req.result
      // The caller already gave up: an open that succeeds once the other tab closes would otherwise leak.
      if (blocked) {
        db.close()
        return
      }
      // A newer version opening elsewhere must not be blocked by this tab in turn.
      db.onversionchange = () => db.close()
      resolve(db)
    }
    req.onerror = () => reject(req.error ?? new Error('IndexedDB-Fehler'))
  })
}

async function withDb<T>(run: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openOfflineDb()
  try {
    return await run(db)
  } finally {
    db.close()
  }
}

export function offlinePut(store: OfflineStoreName, key: string, value: unknown): Promise<void> {
  return withDb((db) => {
    const tx = db.transaction(store, 'readwrite')
    tx.objectStore(store).put(value, key)
    return done(tx)
  })
}

/** Reads and writes one entry in a single transaction, so another tab can't write in between. */
export function offlineUpdate<T>(
  store: OfflineStoreName,
  key: string,
  next: (stored: T | undefined) => T,
): Promise<void> {
  return withDb((db) => {
    const tx = db.transaction(store, 'readwrite')
    const os = tx.objectStore(store)
    const read = os.get(key) as IDBRequest<T | undefined>
    read.onsuccess = () => os.put(next(read.result), key)
    return done(tx)
  })
}

/** Several entries of one store in a single transaction, all or none; `undefined` deletes. */
export function offlinePutAll(store: OfflineStoreName, entries: Record<string, unknown>): Promise<void> {
  return withDb((db) => {
    const tx = db.transaction(store, 'readwrite')
    const os = tx.objectStore(store)
    for (const [key, value] of Object.entries(entries)) {
      if (value === undefined) os.delete(key)
      else os.put(value, key)
    }
    return done(tx)
  })
}

export function offlineDelete(store: OfflineStoreName, key: string): Promise<void> {
  return withDb((db) => {
    const tx = db.transaction(store, 'readwrite')
    tx.objectStore(store).delete(key)
    return done(tx)
  })
}

// Keys only: the image store holds the bytes, which a getAll() would pull into memory.
export function offlineKeys(store: OfflineStoreName): Promise<string[]> {
  return withDb(async (db) => (await request(db.transaction(store).objectStore(store).getAllKeys())).map(String))
}

export function offlineEntries<T = unknown>(store: OfflineStoreName): Promise<{ key: string; value: T }[]> {
  return withDb(async (db) => {
    const os = db.transaction(store).objectStore(store)
    const [keys, values] = await Promise.all([request(os.getAllKeys()), request(os.getAll())])
    return keys.map((key, i) => ({ key: String(key), value: values[i] as T }))
  })
}

export function offlineGet<T = unknown>(store: OfflineStoreName, key: string): Promise<T | undefined> {
  return withDb((db) => request(db.transaction(store).objectStore(store).get(key)) as Promise<T | undefined>)
}

// Foodly's own entries only (not navigator.storage.estimate, which counts the whole origin and is vague in
// WKWebView). Blobs by size, everything else by its JSON length: an estimate, good enough for the limit.
// Not instanceof: a buffer read back from IndexedDB can come from another realm.
const isArrayBuffer = (v: unknown): v is ArrayBuffer => Object.prototype.toString.call(v) === '[object ArrayBuffer]'

export function sizeOf(value: unknown): number {
  if (value instanceof Blob) return value.size
  if (isArrayBuffer(value)) return value.byteLength
  // Cached images are { type, data } records (fake-indexeddb and some engines drop Blobs in structured clone).
  if (value && typeof value === 'object' && isArrayBuffer((value as { data?: unknown }).data))
    return (value as { data: ArrayBuffer }).data.byteLength
  try {
    return new Blob([JSON.stringify(value) ?? '']).size
  } catch {
    return 0
  }
}

// Each image's size sits in `meta` beside it, written in the same transaction, so the usage never reads the bytes.
const IMAGE_SIZE_PREFIX = 'imageSize:'
const imageSizeKey = (hash: string) => IMAGE_SIZE_PREFIX + hash

export function offlinePutImage(hash: string, value: unknown): Promise<void> {
  return withDb((db) => {
    const tx = db.transaction(['images', 'meta'], 'readwrite')
    tx.objectStore('images').put(value, hash)
    tx.objectStore('meta').put(sizeOf(value), imageSizeKey(hash))
    return done(tx)
  })
}

export function offlineImageSize(hash: string): Promise<number | undefined> {
  return offlineGet<number>('meta', imageSizeKey(hash))
}

export function offlineDeleteImage(hash: string): Promise<void> {
  return withDb((db) => {
    const tx = db.transaction(['images', 'meta'], 'readwrite')
    tx.objectStore('images').delete(hash)
    tx.objectStore('meta').delete(imageSizeKey(hash))
    return done(tx)
  })
}

// Images stored before their size was kept are measured once, one by one, and the size is written back, so no
// getAll() ever pulls every image into memory. Only if the image still exists: a clear or eviction may have run.
async function backfillImageSizes(db: IDBDatabase, hashes: string[]): Promise<number> {
  if (!hashes.length) return 0
  try {
    const tx = db.transaction(['images', 'meta'], 'readwrite')
    // Attached before the reads, so an abort while they run still settles it.
    const finished = done(tx)
    const images = tx.objectStore('images')
    const meta = tx.objectStore('meta')
    const sizes = await Promise.all(
      hashes.map((hash) =>
        request(images.get(hash)).then(
          (value) => {
            if (value === undefined) return 0
            const size = sizeOf(value)
            meta.put(size, imageSizeKey(hash))
            return size
          },
          // One unreadable image counts as 0; the others are still measured.
          () => 0,
        ),
      ),
    )
    await finished
    return sizes.reduce((a, b) => a + b, 0)
  } catch {
    return 0
  }
}

// The store's bytes in three parts: the kept shopping lists, the images (each hash once, however many recipes name it, plus its size entry in
// `meta`) and everything else, which the profile calls „Rezepte“: the recipe entries by their JSON (their `bytes`
// already include the images, so they are never summed), the catalogs and the waiting changes. The parts add up
// to everything stored: every image counts once, from its own size.
export type OfflineUsage = { recipes: number; images: number; shopping: number }

export function offlineUsage(): Promise<OfflineUsage> {
  return withDb(async (db) => {
    const tx = db.transaction([...OFFLINE_STORES])
    const sum = (values: unknown[]) => values.reduce<number>((n, v) => n + sizeOf(v), 0)
    const [recipes, metaKeys, metaValues, queue, imageKeys, shopping] = await Promise.all([
      request(tx.objectStore('recipes').getAll()),
      request(tx.objectStore('meta').getAllKeys()),
      request(tx.objectStore('meta').getAll()),
      request(tx.objectStore('queue').getAll()),
      request(tx.objectStore('images').getAllKeys()),
      request(tx.objectStore('shopping').getAll()),
    ])
    const imageSizes = new Map<string, number>()
    let meta = 0
    let sizeEntries = 0
    metaKeys.forEach((key, i) => {
      const k = String(key)
      if (k.startsWith(IMAGE_SIZE_PREFIX)) {
        imageSizes.set(k.slice(IMAGE_SIZE_PREFIX.length), metaValues[i] as number)
        sizeEntries += sizeOf(metaValues[i])
      } else meta += sizeOf(metaValues[i])
    })
    let images = 0
    const missing: string[] = []
    for (const key of imageKeys.map(String)) {
      const size = imageSizes.get(key)
      if (size === undefined) missing.push(key)
      else images += size
    }
    images += sizeEntries + (await backfillImageSizes(db, missing))
    return { recipes: sum(recipes) + meta + sum(queue), images, shopping: sum(shopping) }
  })
}

export async function offlineUsageBytes(): Promise<number> {
  const { recipes, images, shopping } = await offlineUsage()
  return recipes + images + shopping
}

// „Nur Bilder löschen“: the images and their size entries, in one transaction; recipes, catalogs and the queue stay.
export function clearOfflineImages(): Promise<void> {
  return withDb((db) => {
    const tx = db.transaction(['images', 'meta'], 'readwrite')
    tx.objectStore('images').clear()
    tx.objectStore('meta').delete(IDBKeyRange.bound(IMAGE_SIZE_PREFIX, IMAGE_SIZE_PREFIX + '\uffff'))
    return done(tx)
  })
}

export function clearOfflineShopping(overviewKey: string): Promise<void> {
  return withDb((db) => {
    const tx = db.transaction(['shopping', 'meta'], 'readwrite')
    tx.objectStore('shopping').clear()
    tx.objectStore('meta').delete(overviewKey)
    return done(tx)
  })
}

// Empties every store, the image sizes in `meta` included; the settings live outside IndexedDB and stay.
export function clearOfflineStore(): Promise<void> {
  return withDb((db) => {
    const tx = db.transaction([...OFFLINE_STORES], 'readwrite')
    for (const name of OFFLINE_STORES) tx.objectStore(name).clear()
    return done(tx)
  })
}
