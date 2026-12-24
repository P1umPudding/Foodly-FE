// Lets the user cut a photo before it goes on (#867): `crop` settles with the photo to use, or null when it was
// cancelled. A photo that can't be opened here (e.g. HEIC in most browsers) goes on as it is, without the dialog.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { decodePhoto } from '../../api/cropPhoto'
import { PhotoCropDialog, type OpenPhoto } from './PhotoCropDialog'

type Request = { settle: (photo: Blob | null) => void; open?: OpenPhoto }

export function usePhotoCrop(returnFocus: () => void): {
  crop: (file: Blob) => Promise<Blob | null>
  cancel: () => void
  // The photo is being decoded; the dialog follows.
  opening: boolean
  dialog: ReactNode
} {
  const [opening, setOpening] = useState(false)
  const [shown, setShown] = useState<Request | null>(null)
  const current = useRef<Request | null>(null)
  const mounted = useRef(false)

  // Only the request it belongs to: a cut still being encoded when it was cancelled must not settle the next photo.
  const finish = useCallback((request: Request | null, photo: Blob | null) => {
    if (!request || current.current !== request) return
    current.current = null
    setOpening(false)
    setShown(null)
    // Up to ~50 MB per photo, which need not wait for the garbage collector.
    if (request.open) {
      URL.revokeObjectURL(request.open.src)
      request.open.bitmap.close()
    }
    request.settle(photo)
  }, [])
  const cancel = useCallback(() => finish(current.current, null), [finish])
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      cancel()
    }
  }, [cancel])

  const crop = useCallback(
    async (file: Blob): Promise<Blob | null> => {
      cancel()
      // The native camera may answer after the page is gone.
      if (!mounted.current) return null
      if (typeof createImageBitmap !== 'function') return file
      let settle!: Request['settle']
      const result = new Promise<Blob | null>((resolve) => (settle = resolve))
      const request: Request = { settle }
      current.current = request
      setOpening(true)
      const bitmap = await decodePhoto(file)
      if (current.current !== request) bitmap?.close()
      else if (!bitmap) finish(request, file)
      else {
        request.open = { file, bitmap, src: URL.createObjectURL(file) }
        setOpening(false)
        setShown(request)
      }
      return result
    },
    [cancel, finish],
  )

  const dialog = shown?.open && (
    <PhotoCropDialog
      key={shown.open.src}
      photo={shown.open}
      onDone={(photo) => finish(shown, photo)}
      returnFocus={returnFocus}
    />
  )
  return { crop, cancel, opening, dialog }
}
