// A photo shared to Foodly (#645) on its way into „Rezept aus Foto“: the router state carries only its id in
// photoHandoff, like the photo for the recipe image (#400).
export const sharedPhotoState = (photoId: string) => ({ sharedPhoto: photoId })

export function readSharedPhoto(state: unknown): string | null {
  const id = typeof state === 'object' && state !== null ? (state as { sharedPhoto?: unknown }).sharedPhoto : undefined
  return typeof id === 'string' ? id : null
}
