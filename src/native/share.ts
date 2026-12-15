// The system share sheet in the native app (#513). Only the native shell calls it; the web uses navigator.share or the
// clipboard (src/lib/shareLink.ts) and never loads the plugin.
let plugin: Promise<typeof import('@capacitor/share')> | null = null
const loadPlugin = () => (plugin ??= import('@capacitor/share'))

// Resolves when the sheet closes, also when the user cancels it: a cancel is no error worth showing.
export async function shareNative({ url, title }: { url: string; title?: string }): Promise<void> {
  const { Share } = await loadPlugin()
  try {
    await Share.share({ url, title, dialogTitle: title })
  } catch (e) {
    // Both platforms reject a dismissed sheet with "Share canceled".
    if (e instanceof Error && /cancel/i.test(e.message)) return
    throw e
  }
}
