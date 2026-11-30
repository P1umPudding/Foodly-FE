// Connection type for the offline sync's "Nur WLAN" settings (#362). Natively from @capacitor/network: WKWebView has
// no navigator.connection, and the Android WebView's isn't reliable. Anything but Wi-Fi counts as mobile there (the
// safe side). On the web navigator.connection decides; desktop browsers report no type and count as Wi-Fi.
import { isNative } from './platform'
import { withBridgeTimeout } from './storage'

export type ConnectionType = 'wifi' | 'mobile'

type NetworkInformation = { type?: string }

function webType(): ConnectionType {
  const type = (navigator as Navigator & { connection?: NetworkInformation }).connection?.type
  return type === undefined || type === 'wifi' || type === 'ethernet' ? 'wifi' : 'mobile'
}

let plugin: Promise<typeof import('@capacitor/network')> | null = null
const loadPlugin = () => (plugin ??= import('@capacitor/network'))

const fromStatus = ({ connectionType }: { connectionType: string }): ConnectionType =>
  connectionType === 'wifi' ? 'wifi' : 'mobile'

// Only change events are kept, never a getStatus answer: without a working listener nothing could update it.
let fromEvent: ConnectionType | undefined
// What callers last got, the mobile fallback included: a change is measured against it, so a switch to Wi-Fi after a
// failed getStatus still reports, while a first event that repeats it (Android sends one on registering) doesn't.
let lastServed: ConnectionType | undefined
let pending: Promise<ConnectionType> | null = null
let listening: Promise<void> | null = null
const subscribers = new Set<(type: ConnectionType) => void>()

function ensureListener(): Promise<void> {
  return (listening ??= (async () => {
    // iOS can skip path updates while suspended: after resuming, ask again.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') fromEvent = undefined
    })
    const { Network } = await loadPlugin()
    await Network.addListener('networkStatusChange', (status) => {
      const next = fromStatus(status)
      const prev = fromEvent ?? lastServed
      fromEvent = next
      if (prev !== undefined && next !== prev) subscribers.forEach((fn) => fn(next))
    })
  })().catch(() => {}))
}

function serve(type: ConnectionType): ConnectionType {
  lastServed = type
  return type
}

export function connectionType(): Promise<ConnectionType> {
  if (!isNative()) return Promise.resolve(webType())
  void ensureListener()
  if (fromEvent) return Promise.resolve(serve(fromEvent))
  pending ??= withBridgeTimeout(
    loadPlugin().then(({ Network }) => Network.getStatus()),
    'Network',
  )
    .then(fromStatus, () => 'mobile' as const)
    .finally(() => {
      pending = null
    })
  // An event that arrived while getStatus was on its way is newer.
  return pending.then((type) => serve(fromEvent ?? type))
}

// Natively only: the web gets no change events (the sync's `online` trigger covers it).
export function onConnectionTypeChange(fn: (type: ConnectionType) => void): () => void {
  if (!isNative()) return () => {}
  subscribers.add(fn)
  void ensureListener()
  return () => subscribers.delete(fn)
}
