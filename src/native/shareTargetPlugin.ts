// The ShareTarget plugin's JS side (#645), loaded only on demand by shareTarget.ts, so that neither @capacitor/core nor
// registerPlugin ends up in the web entry chunk (docs/native.md, Entry-Check).
import { Capacitor, registerPlugin } from '@capacitor/core'

export type RawShare = {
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

export const ShareTarget = registerPlugin<ShareTargetPlugin>('ShareTarget')
export const fileUrl = (path: string) => Capacitor.convertFileSrc(`file://${path}`)
