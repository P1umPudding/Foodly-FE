// The native app's own version (versionName and versionCode, set by scripts/build-apk.sh): shown in the profile (#561),
// compared with the server's version.json by „Nach Updates suchen“ (#562). The web build never loads @capacitor/app;
// null there and when the plugin fails.
import { isNative } from './platform'

async function appInfo() {
  if (!isNative()) return null
  try {
    const { App } = await import('@capacitor/app')
    return await App.getInfo()
  } catch (error) {
    console.error(error)
    return null
  }
}

export async function nativeAppVersion(): Promise<string | null> {
  return (await appInfo())?.version || null
}

// Android's versionCode, as a string from the plugin.
export async function nativeAppBuild(): Promise<number | null> {
  const build = Number((await appInfo())?.build)
  return Number.isInteger(build) && build > 0 ? build : null
}
