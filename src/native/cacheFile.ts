// Files for the share sheet (#646), written to the app's cache. The bridge only takes strings, so a file goes over as
// base64 in pieces: one string for a ZIP full of photos could exhaust the WebView's memory.
let plugin: Promise<typeof import('@capacitor/filesystem')> | null = null
const loadPlugin = () => (plugin ??= import('@capacitor/filesystem'))

const FOLDER = 'exports'
export const CHUNK_BYTES = 1_500_000

// The file's URI. Earlier exports go first; not right after sharing, the receiving app may still be reading then.
export async function writeCacheFile(file: Blob, name: string, signal: AbortSignal): Promise<string> {
  const { Directory, Filesystem } = await loadPlugin()
  const directory = Directory.Cache
  await Filesystem.rmdir({ path: FOLDER, directory, recursive: true }).catch(() => {
    // Nothing exported yet.
  })
  // A folder per run: the last write of an aborted run must not end up in the next run's file.
  const path = `${FOLDER}/${Date.now()}/${name}`
  signal.throwIfAborted()
  await Filesystem.writeFile({ path, directory, data: await base64(file.slice(0, CHUNK_BYTES)), recursive: true })
  for (let at = CHUNK_BYTES; at < file.size; at += CHUNK_BYTES) {
    signal.throwIfAborted()
    await Filesystem.appendFile({ path, directory, data: await base64(file.slice(at, at + CHUNK_BYTES)) })
  }
  const { uri } = await Filesystem.getUri({ path, directory })
  signal.throwIfAborted()
  return uri
}

function base64(piece: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const url = reader.result as string
      resolve(url.slice(url.indexOf(',') + 1))
    }
    reader.onerror = () => reject(reader.error ?? new Error('read failed'))
    reader.readAsDataURL(piece)
  })
}
