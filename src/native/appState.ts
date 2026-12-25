// The app coming back to the foreground (#636) or leaving it (#837). Its own module so a caller doesn't load the timer
// notifications' plugins with it. Web: a no-op, the plugin is never loaded (`visibilitychange` covers the browser).
import type { PluginListenerHandle } from '@capacitor/core'
import { isNative } from './platform'

let plugin: Promise<typeof import('@capacitor/app')> | null = null
const loadPlugin = () => (plugin ??= import('@capacitor/app'))

export const onAppResume = (handler: () => void) => onAppState(true, handler)
export const onAppPause = (handler: () => void) => onAppState(false, handler)

function onAppState(active: boolean, handler: () => void): () => void {
  if (!isNative()) return () => {}
  let disposed = false
  let handle: PluginListenerHandle | null = null
  void loadPlugin()
    .then(({ App }) =>
      App.addListener('appStateChange', ({ isActive }) => {
        if (isActive === active && !disposed) handler()
      }),
    )
    .then((h) => {
      if (disposed) void h.remove()
      else handle = h
    })
    .catch(() => {})
  return () => {
    disposed = true
    void handle?.remove()
  }
}
