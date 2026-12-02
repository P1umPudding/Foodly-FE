// The QR scanner of the URL import (#405), on the web and in the app (#419): the live camera, and a picture as the way
// out when there is no camera or no access. In the app that way out is the native photo prompt (`onPhoto`) instead of
// the file picker. Lazy, like the decoder behind it.
import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import { Button, Spinner } from '@postxl/ui-components'
import { Camera as CameraIcon, ImagePlus, RotateCcw } from 'lucide-react'
import { decodeQr, decodeQrFile, firstLink, QR_NO_LINK, QR_NOT_FOUND } from '../../import/qr'

const NO_CAMERA = 'Keine Kamera verfügbar. Du kannst ein Bild mit dem QR-Code wählen.'
const NO_ACCESS = 'Kein Zugriff auf die Kamera. Du kannst ein Bild mit dem QR-Code wählen.'
const NO_CAMERA_NATIVE = 'Keine Kamera verfügbar. Du kannst ein Foto mit dem QR-Code aufnehmen oder wählen.'
const NO_ACCESS_NATIVE =
  'Kein Zugriff auf die Kamera. Du kannst ein Foto mit dem QR-Code aufnehmen oder wählen. Den Zugriff kannst du in den Einstellungen erlauben.'
// Often enough for a held-up code, rarely enough that jsQR doesn't keep a phone busy.
const SCAN_INTERVAL_MS = 200

type View = { kind: 'camera' } | { kind: 'reading' } | { kind: 'result'; message: string }
// The reason, not the text: the text depends on `onPhoto`, and a new `onPhoto` must not restart the camera.
type Camera = { kind: 'starting' } | { kind: 'live' } | { kind: 'unavailable'; denied: boolean }

export function QrScanner({
  onLink,
  onCancel,
  onPhoto,
}: {
  onLink: (url: string) => void
  onCancel: () => void
  onPhoto?: () => void
}) {
  const [view, setView] = useState<View>({ kind: 'camera' })
  const [camera, setCamera] = useState<Camera>({ kind: 'starting' })
  const videoRef = useRef<HTMLVideoElement>(null)
  const statusRef = useRef<HTMLParagraphElement>(null)
  const mounted = useRef(false)
  // Stops the running camera now. The photo prompt needs the camera itself, so it must not wait for the unmount.
  const stopCamera = useRef<() => void>(() => undefined)
  const pickerId = useId()
  // The newest callback without restarting the camera when the parent re-renders.
  const onLinkRef = useRef(onLink)
  useEffect(() => {
    onLinkRef.current = onLink
  }, [onLink])

  // The scan button that opened the scanner is gone: focus goes to what the scanner says, so it is read out.
  useEffect(() => {
    mounted.current = true
    statusRef.current?.focus()
    return () => {
      mounted.current = false
    }
  }, [])

  // The camera runs only while the view is the camera: a result, a chosen picture and leaving all stop its tracks. Each
  // run has its own `cancelled`, so a stream or a decode that settles after its run ended (Scan abbrechen, the dialog
  // closed, StrictMode's second mount, which in dev briefly asks for the camera twice) neither keeps the camera on nor
  // reports a link.
  const scanning = view.kind === 'camera'
  useEffect(() => {
    // Rendered for the whole camera view, also while unavailable, so a retry always finds it.
    const video = videoRef.current
    if (!scanning || !video) return
    let cancelled = false
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = () => {
      clearTimeout(timer)
      stream?.getTracks().forEach((track) => {
        track.stop()
      })
      stream = null
      video.srcObject = null
    }
    stopCamera.current = () => {
      cancelled = true
      stop()
    }

    const scan = async () => {
      let texts: string[] = []
      try {
        texts = await decodeQr(video, { live: true })
      } catch {
        // A frame that can't be read yet; the next one may.
      }
      if (cancelled) return
      const link = firstLink(texts)
      if (link !== null) {
        stop()
        onLinkRef.current(link)
      } else if (texts.length > 0) {
        // Paused on a code without a link, or the hint would flicker while it stays in view.
        stop()
        setView({ kind: 'result', message: QR_NO_LINK })
      } else {
        timer = setTimeout(() => {
          void scan()
        }, SCAN_INTERVAL_MS)
      }
    }

    const start = async () => {
      setCamera({ kind: 'starting' })
      // Missing outside a secure context (plain http), like a device without a camera.
      const media = navigator.mediaDevices as MediaDevices | undefined
      if (!media?.getUserMedia) {
        setCamera({ kind: 'unavailable', denied: false })
        return
      }
      try {
        const opened = await media.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
        if (cancelled) {
          opened.getTracks().forEach((track) => {
            track.stop()
          })
          return
        }
        stream = opened
        video.srcObject = opened
        const ready = () => {
          if (cancelled) return
          setCamera({ kind: 'live' })
          void scan()
        }
        if (video.readyState >= HTMLMediaElement.HAVE_METADATA) ready()
        else video.addEventListener('loadedmetadata', ready, { once: true })
        // autoPlay starts it too; a refused play() (power saving) only freezes the preview, the scan goes on.
        video.play().catch(() => undefined)
      } catch (e) {
        if (cancelled) return
        const denied = e instanceof Error && (e.name === 'NotAllowedError' || e.name === 'SecurityError')
        setCamera({ kind: 'unavailable', denied })
      }
    }

    void start()
    return () => {
      cancelled = true
      stopCamera.current = () => undefined
      stop()
    }
  }, [scanning])

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    // Cleared, so choosing the same picture again still fires a change.
    e.target.value = ''
    if (!file) return
    setView({ kind: 'reading' })
    let texts: string[] = []
    try {
      texts = await decodeQrFile(file)
    } catch {
      // Not a readable picture: the same as one without a code.
    }
    if (!mounted.current) return
    const link = firstLink(texts)
    if (link !== null) onLinkRef.current(link)
    else setView({ kind: 'result', message: texts.length > 0 ? QR_NO_LINK : QR_NOT_FOUND })
  }

  const status =
    view.kind === 'reading'
      ? 'Bild wird gelesen …'
      : view.kind === 'result'
        ? view.message
        : camera.kind === 'starting'
          ? 'Kamera wird gestartet …'
          : camera.kind === 'unavailable'
            ? unavailableMessage(camera.denied, onPhoto !== undefined)
            : 'Halte den QR-Code in den Rahmen.'
  const busy = view.kind === 'reading' || (view.kind === 'camera' && camera.kind === 'starting')

  return (
    <div className="flex flex-col gap-3">
      {view.kind === 'camera' && (
        <div
          hidden={camera.kind === 'unavailable'}
          className="relative aspect-[4/3] w-full overflow-hidden rounded-md border bg-muted"
        >
          <video
            ref={videoRef}
            aria-label="Kameravorschau"
            autoPlay
            muted
            playsInline
            className="size-full object-cover"
          />
          {/* The frame only guides the aim; the whole picture is read. */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-[18%] rounded-md border-2 border-background/80 shadow-[0_0_0_9999px] shadow-foreground/30"
          />
        </div>
      )}
      <p
        ref={statusRef}
        role="status"
        tabIndex={-1}
        className="flex items-center gap-2 text-sm text-muted-foreground outline-none"
      >
        {busy && <Spinner className="size-4" />}
        {status}
      </p>
      <div className="flex flex-wrap gap-2">
        {view.kind === 'result' && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setView({ kind: 'camera' })
              // This button goes away with the result.
              statusRef.current?.focus()
            }}
          >
            <RotateCcw aria-hidden />
            Erneut scannen
          </Button>
        )}
        {onPhoto ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              stopCamera.current()
              onPhoto()
            }}
          >
            <CameraIcon aria-hidden />
            Foto aufnehmen oder wählen
          </Button>
        ) : (
          <>
            {/* No `capture`: phones would then open only the camera; without it they offer camera and gallery. */}
            {/* eslint-disable-next-line react/forbid-elements -- native file picker, @postxl/ui-components has no file input */}
            <input
              id={pickerId}
              type="file"
              accept="image/*"
              className="peer sr-only"
              disabled={view.kind === 'reading'}
              onChange={(e) => {
                void onFile(e)
              }}
            />
            <Button
              asChild
              variant="outline"
              size="sm"
              className="peer-focus-visible:border-ring peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50 peer-disabled:pointer-events-none peer-disabled:opacity-50"
            >
              <label htmlFor={pickerId}>
                <ImagePlus aria-hidden />
                Bild mit QR-Code wählen
              </label>
            </Button>
          </>
        )}
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Scan abbrechen
        </Button>
      </div>
    </div>
  )
}

function unavailableMessage(denied: boolean, native: boolean): string {
  if (native) return denied ? NO_ACCESS_NATIVE : NO_CAMERA_NATIVE
  return denied ? NO_ACCESS : NO_CAMERA
}
