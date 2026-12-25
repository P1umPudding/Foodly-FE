// The microphone in „Mehrere auf einmal“ (#837): what is said goes into the text while speaking, after what was there.
import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@postxl/ui-components'
import { Mic, Square } from 'lucide-react'
import { useOffline } from '../../hooks/useOffline'
import { platform } from '../../native/platform'
import type { Recording, SpeechEngine, SpeechError } from '../../native/speech'
import { appendSpoken } from '../../shopping/quickEntry'

type Phase = 'idle' | 'starting' | 'listening' | 'stopping'

const WHERE_TO_ALLOW = {
  web: 'Erlaube es in den Einstellungen deines Browsers für diese Seite.',
  android: 'Erlaube es in den Android-Einstellungen unter Apps → Foodly → Berechtigungen.',
  ios: 'Erlaube Mikrofon und Spracherkennung in den iOS-Einstellungen unter Foodly.',
}
const errorText = (error: SpeechError) =>
  ({
    denied: `Foodly darf das Mikrofon nicht benutzen. ${WHERE_TO_ALLOW[platform()]} Tippen geht weiter.`,
    nothing: 'Nichts verstanden. Versuch es noch einmal oder tippe die Artikel ein.',
    network: 'Die Spracherkennung ist gerade nicht erreichbar. Prüfe deine Verbindung oder tippe die Artikel ein.',
    failed: 'Die Spracherkennung funktioniert gerade nicht. Tippe die Artikel ein.',
  })[error]

export function useVoiceInput({
  engine,
  open,
  autoStart,
  locked,
  text,
  setText,
  itemCount,
}: {
  engine: SpeechEngine | null
  open: boolean
  autoStart: boolean
  /** The text must not change now. */
  locked: boolean
  text: string
  setText: (text: string) => void
  /** Read from the text so far. */
  itemCount: number
}) {
  const buttonId = `${useId()}-voice`
  const offline = useOffline()
  const [phase, setPhase] = useState<Phase>('idle')
  const [message, setMessage] = useState('')
  const current = useRef<Recording | null>(null)
  const recording = phase !== 'idle'
  const countNow = useRef(itemCount)
  useEffect(() => {
    countNow.current = itemCount
  }, [itemCount])

  const start = () => {
    if (!engine || current.current || locked || offline) return
    const before = text
    setPhase('starting')
    setMessage('Mikrofon wird eingeschaltet …')
    current.current = engine.start({
      onListening: () => {
        setPhase('listening')
        setMessage('Foodly hört zu.')
      },
      onText: (spoken) => setText(appendSpoken(before, spoken)),
      onEnd: (error) => {
        current.current = null
        setPhase('idle')
        // With the count, whose own line was silent meanwhile.
        const count = countNow.current
        setMessage(error ? errorText(error) : `Aufnahme beendet${count > 0 ? `, ${count} Artikel erkannt` : ''}.`)
      },
    })
  }
  const stop = () => {
    if (!current.current) return
    if (phase === 'listening') setPhase('stopping')
    current.current.stop()
  }

  useEffect(() => {
    if (!open) return
    return () => {
      current.current?.cancel()
      current.current = null
    }
  }, [open])

  // Once, on opening. A timer, as StrictMode's trial run would otherwise take the recording away again.
  const first = useRef(autoStart ? start : null)
  useEffect(() => {
    const timer = setTimeout(() => {
      first.current?.()
      first.current = null
    })
    return () => clearTimeout(timer)
  }, [])

  const off = !recording && (locked || offline)
  const control = engine && (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {/* One button for both, so the focus stays on it. */}
      <Button
        id={buttonId}
        type="button"
        size="sm"
        variant={recording ? 'default' : 'outline'}
        aria-disabled={off || phase === 'stopping' || undefined}
        className="shrink-0 gap-1.5 touch:h-11 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        onClick={recording ? stop : start}
      >
        {recording ? <Square aria-hidden className="size-4 fill-current" /> : <Mic aria-hidden className="size-4" />}
        {recording ? 'Stopp' : 'Artikel einsprechen'}
      </Button>
      {phase === 'listening' && (
        <span aria-hidden className="size-2.5 animate-pulse rounded-full bg-destructive motion-reduce:animate-none" />
      )}
      <div className="min-w-56 flex-1 text-sm text-muted-foreground">
        <span role="status">{message}</span>
        {/* Not announced: the microphone would hear the screen reader say it. */}
        {phase === 'listening' && ' Sag „und“ zwischen den Artikeln.'}
      </div>
    </div>
  )

  return {
    control,
    recording,
    stop,
    // For Radix: onto the button, on touch too, as it brings up no keyboard.
    onOpenAutoFocus: (e: Event) => {
      e.preventDefault()
      const button = document.getElementById(buttonId)
      ;(button ?? (e.target as HTMLElement | null))?.focus()
    },
  }
}
