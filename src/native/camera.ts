// The native camera for „Rezept aus Foto“ (#359), the QR scan of the URL import (#405) and the profile picture (#576):
// one prompt, camera or photo library; the recipe editor on Android goes straight to the camera (#962). Only the native
// shell calls it; the web build uses file inputs (and the live camera for QR codes) and never loads the plugin.
// getPhoto is deprecated in favour of takePhoto/chooseFromGallery, but it is the one call that offers both sources and
// hands back the image itself (DataUrl) instead of a native file URI that would need another read.
let plugin: Promise<typeof import('@capacitor/camera')> | null = null
const loadPlugin = () => (plugin ??= import('@capacitor/camera'))

// null when the user cancels.
export const takeRecipePhoto = () => takePhoto('Rezeptfoto')
export const takeQrPhoto = () => takePhoto('QR-Code')
export const takeProfilePhoto = () => takePhoto('Profilbild')
// Without the prompt: the caller has already asked where the photo comes from.
export const takeCameraPhoto = () => takePhoto('Rezeptfoto', 'Camera')

// The plugin gives no error codes, only these messages (LegacyCameraFlow.java): permission refused, no camera, no
// camera app.
export const isCameraUnavailable = (e: unknown) =>
  e instanceof Error && /denied access to camera|have a camera available|resolve camera activity/i.test(e.message)

async function takePhoto(header: string, source: 'Prompt' | 'Camera' = 'Prompt'): Promise<Blob | null> {
  const { Camera, CameraResultType, CameraSource } = await loadPlugin()
  try {
    const photo = await Camera.getPhoto({
      resultType: CameraResultType.DataUrl,
      source: CameraSource[source],
      quality: 80,
      promptLabelHeader: header,
      promptLabelPhoto: 'Aus Fotos wählen',
      promptLabelPicture: 'Foto aufnehmen',
      promptLabelCancel: 'Abbrechen',
    })
    return photo.dataUrl ? dataUrlToBlob(photo.dataUrl) : null
  } catch (e) {
    // The plugin rejects a cancelled prompt or camera with this message on both platforms.
    if (e instanceof Error && /cancel/i.test(e.message)) return null
    throw e
  }
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, data] = dataUrl.split(',', 2)
  const type = /^data:([^;]+)/.exec(head)?.[1] ?? 'image/jpeg'
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
  return new Blob([bytes], { type })
}
