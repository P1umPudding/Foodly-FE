// Hands a file made in the browser to the user: a download on the web, saved and shared in the native app (its WebView
// has no downloads).
import { isNative } from '../native/platform'

// false: the user closed the native share sheet without choosing anything.
export async function saveFile(file: Blob, name: string, title: string, signal: AbortSignal): Promise<boolean> {
  if (!isNative()) {
    downloadFile(file, name)
    return true
  }
  const [{ writeCacheFile }, { shareNativeFile }] = await Promise.all([
    import('../native/cacheFile'),
    import('../native/share'),
  ])
  const uri = await writeCacheFile(file, name, signal)
  return shareNativeFile({ uri, title })
}

export function downloadFile(file: Blob, name: string): void {
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  // Well after the click has handed the file over: revoking at once can cancel the download (Safari).
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
