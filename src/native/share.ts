// The system share sheet in the native app (#513). Only the native shell calls it; the web uses navigator.share or the
// clipboard (src/lib/shareLink.ts) and never loads the plugin.
import type { ShareOptions } from '@capacitor/share'

let plugin: Promise<typeof import('@capacitor/share')> | null = null
const loadPlugin = () => (plugin ??= import('@capacitor/share'))

export async function shareNative({ url, title }: { url: string; title?: string }): Promise<void> {
  await openSheet({ url, title, dialogTitle: title })
}

// A file from the app's cache (cacheFile.ts). false: the user closed the sheet, so the file went nowhere.
export function shareNativeFile({ uri, title }: { uri: string; title: string }): Promise<boolean> {
  return openSheet({ files: [uri], title, dialogTitle: title })
}

// Resolves when the sheet closes; a cancel (false) is no error worth showing.
async function openSheet(options: ShareOptions): Promise<boolean> {
  const { Share } = await loadPlugin()
  try {
    await Share.share(options)
    return true
  } catch (e) {
    // Both platforms reject a dismissed sheet with "Share canceled".
    if (e instanceof Error && /cancel/i.test(e.message)) return false
    throw e
  }
}
