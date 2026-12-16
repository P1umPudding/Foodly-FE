// The native app's own version (versionName, set by scripts/build-apk.sh), shown in the profile (#561). The web build
// never loads @capacitor/app; null there and when the plugin fails, since the line is only a detail.
import { isNative } from './platform'

export async function nativeAppVersion(): Promise<string | null> {
  if (!isNative()) return null
  try {
    const { App } = await import('@capacitor/app')
    return (await App.getInfo()).version || null
  } catch (error) {
    console.error(error)
    return null
  }
}
