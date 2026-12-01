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

// The known type: change events, and getStatus answers once the listener is in place (without a working listener
// nothing would update a stored answer). Cleared on resume: iOS can skip path updates while suspended.
let known: ConnectionType | undefined
let listenerReady = false
// What callers last got, the mobile fallback included: a change is measured against it, so a switch to Wi-Fi after a
// failed getStatus still reports, while a first event that repeats it (Android sends one on registering) doesn't.
let lastServed: ConnectionType | undefined
let pending: Promise<ConnectionType | null> | null = null
let listening: Promise<void> | null = null
const subscribers = new Set<(type: ConnectionType) => void>()

function notify(next: ConnectionType, prev: ConnectionType | undefined) {
  if (prev !== undefined && next !== prev) subscribers.forEach((fn) => fn(next))
}

function ensureListener(): Promise<void> {
  return (listening ??= (async () => {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return
      known = undefined
      // A switch made in the background sent no event the app could act on.
      const prev = lastServed
      void connectionType().then((type) => notify(type, prev))
    })
    const { Network } = await loadPlugin()
    await Network.addListener('networkStatusChange', (status) => {
      const next = fromStatus(status)
      const prev = known ?? lastServed
      known = next
      notify(next, prev)
    })
    listenerReady = true
  })().catch(() => {}))
}

function serve(type: ConnectionType): ConnectionType {
  lastServed = type
  return type
}

export function connectionType(): Promise<ConnectionType> {
  if (!isNative()) return Promise.resolve(webType())
  void ensureListener()
  if (known) return Promise.resolve(serve(known))
  pending ??= withBridgeTimeout(
    loadPlugin().then(({ Network }) => Network.getStatus()),
    'Network',
  )
    .then(fromStatus, () => null)
    .finally(() => {
      pending = null
    })
  return pending.then((answer) => {
    if (answer && listenerReady && !known) known = answer
    // An event that arrived while getStatus was on its way is newer; no answer counts as mobile (the safe side).
    return serve(known ?? answer ?? 'mobile')
  })
}

// Natively only: the web gets no change events (the sync's `online` trigger covers it).
export function onConnectionTypeChange(fn: (type: ConnectionType) => void): () => void {
  if (!isNative()) return () => {}
  subscribers.add(fn)
  void ensureListener()
  return () => void subscribers.delete(fn)
}
