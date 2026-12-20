// „Teilen an Foodly“ (#645) in the Android app: what another app shared, from the app's own ShareTarget plugin
// (android/…/ShareTargetPlugin.java). The plugin keeps the latest share until consume() takes it; its event only says
// that there is one. So a share from the cold start, which arrives before anyone listens, is fetched right away, later
// ones on the event. Web and iOS: a no-op (the installed web app uses share_target and /share instead).
import { platform } from './platform'

export type SharedItem =
  | { kind: 'text'; text: string }
  | { kind: 'image'; photo: Blob }
  // The photo couldn't be read or is too large; the plugin says which.
  | { kind: 'error'; reason: 'too-large' | 'unreadable' }

type RawShare = {
  kind?: 'text' | 'image' | 'error'
  text?: string | null
  subject?: string | null
  path?: string
  mimeType?: string | null
  reason?: string
}

interface ShareTargetPlugin {
  consume(): Promise<RawShare>
  addListener(event: 'shareReceived', handler: () => void): Promise<{ remove: () => Promise<void> }>
}

type Core = typeof import('@capacitor/core')
let core: Promise<{ plugin: ShareTargetPlugin; Capacitor: Core['Capacitor'] }> | null = null
const loadPlugin = () =>
  (core ??= import('@capacitor/core').then(({ registerPlugin, Capacitor }) => ({
    plugin: registerPlugin<ShareTargetPlugin>('ShareTarget'),
    Capacitor,
  })))

async function toItem(raw: RawShare, Capacitor: Core['Capacitor']): Promise<SharedItem | null> {
  if (raw.kind === 'text') {
    // Some apps put the link only into the subject.
    const text = [raw.text, raw.subject].filter((t): t is string => typeof t === 'string' && t !== '').join('\n')
    return { kind: 'text', text }
  }
  if (raw.kind === 'image' && raw.path) {
    try {
      const response = await fetch(Capacitor.convertFileSrc(`file://${raw.path}`))
      if (!response.ok) return { kind: 'error', reason: 'unreadable' }
      const blob = await response.blob()
      return { kind: 'image', photo: raw.mimeType ? new Blob([blob], { type: raw.mimeType }) : blob }
    } catch {
      return { kind: 'error', reason: 'unreadable' }
    }
  }
  if (raw.kind === 'error') return { kind: 'error', reason: raw.reason === 'too-large' ? 'too-large' : 'unreadable' }
  return null
}

export function onShare(handler: (item: SharedItem) => void): () => void {
  if (platform() !== 'android') return () => {}
  let disposed = false
  let handle: { remove: () => Promise<void> } | null = null
  void loadPlugin()
    .then(async ({ plugin, Capacitor }) => {
      const take = async () => {
        if (disposed) return
        const item = await toItem(await plugin.consume(), Capacitor)
        if (item !== null && !disposed) handler(item)
      }
      const h = await plugin.addListener('shareReceived', () => void take().catch(() => {}))
      if (disposed) void h.remove()
      else handle = h
      await take()
    })
    // An older shell without the plugin (a live update ahead of its APK): no share target, nothing to report.
    .catch(() => {})
  return () => {
    disposed = true
    void handle?.remove()
  }
}
