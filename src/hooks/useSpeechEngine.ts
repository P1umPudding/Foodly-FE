import { useEffect, useState } from 'react'
import { onAppResume } from '../native/appState'
import { speechEngine, type SpeechEngine } from '../native/speech'

// Speech recognition of this device or browser (#837); null while asking and where there is none. Asked again when the
// app or the network comes back: iOS may say no without a connection.
export function useSpeechEngine(): SpeechEngine | null {
  const [engine, setEngine] = useState<SpeechEngine | null>(null)
  useEffect(() => {
    let gone = false
    let known = false
    const ask = () => {
      if (known) return
      void speechEngine().then((found) => {
        if (gone || known || !found) return
        known = true
        setEngine(found)
      })
    }
    ask()
    const unwatch = onAppResume(ask)
    window.addEventListener('online', ask)
    return () => {
      gone = true
      unwatch()
      window.removeEventListener('online', ask)
    }
  }, [])
  return engine
}
