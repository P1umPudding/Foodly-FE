// The native camera for „Rezept aus Foto“ (#359): one prompt, camera or photo library. Only the native shell calls it;
// the web build uses a file input and never loads the plugin.
// getPhoto is deprecated in favour of takePhoto/chooseFromGallery, but it is the one call that offers both sources and
// hands back the image itself (DataUrl) instead of a native file URI that would need another read.
let plugin: Promise<typeof import('@capacitor/camera')> | null = null
const loadPlugin = () => (plugin ??= import('@capacitor/camera'))

// null when the user cancels.
export async function takeRecipePhoto(): Promise<Blob | null> {
  const { Camera, CameraResultType, CameraSource } = await loadPlugin()
  try {
    const photo = await Camera.getPhoto({
      resultType: CameraResultType.DataUrl,
      source: CameraSource.Prompt,
      quality: 80,
      promptLabelHeader: 'Rezeptfoto',
      promptLabelPhoto: 'Aus Fotos wählen',
      promptLabelPicture: 'Foto aufnehmen',
      promptLabelCancel: 'Abbrechen',
    })
    return photo.dataUrl ? dataUrlToBlob(photo.dataUrl) : null
  } catch (e) {
    // The plugin rejects a cancelled prompt with this message on both platforms.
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
