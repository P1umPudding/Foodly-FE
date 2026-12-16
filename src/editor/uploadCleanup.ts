// Photos uploaded in the editor land in the image store at once (POST /images). One that never makes it into a saved
// recipe (discarded draft, removed before the save) is deleted right away instead of waiting for the server's orphan
// cleanup (#555). Only this session's uploads are ever deleted: never the recipe's saved images, never anything the
// editor didn't upload itself (an import's source recipe, a copy's images).

import type { Hash, ImageId, ImageRef } from '../api/protocol'

export type ImageIds = Iterable<ImageId>

export class UploadCleanup {
  // `inDraft`: the upload has reached a rendered draft. Until then a save can't tell it from a removed one: it is in
  // neither the saved value nor the draft the editor last rendered.
  private readonly uploads = new Map<ImageId, { hash: Hash; inDraft: boolean }>()
  // The recipe's state as loaded: the same bytes uploaded again come back under the same id.
  private readonly loaded = new Set<ImageId>()
  private closed = false

  constructor(private readonly remove: (hash: Hash) => Promise<void>) {}

  protect(ids: ImageIds): void {
    for (const id of ids) {
      this.loaded.add(id)
      this.uploads.delete(id)
    }
  }

  track(image: ImageRef): void {
    if (this.loaded.has(image.id)) return
    // An upload that lands after the editor closed belongs to no draft any more.
    if (this.closed) this.delete(image.hash)
    else this.uploads.set(image.id, { hash: image.hash, inDraft: false })
  }

  observe(draftIds: ImageIds): void {
    for (const id of draftIds) {
      const upload = this.uploads.get(id)
      if (upload) upload.inDraft = true
    }
  }

  // After a save: uploads neither in the saved state nor in the draft being edited go. The others stay tracked, saved
  // or not: a later save without them deletes them too.
  release(saved: ImageIds, inUse: ImageIds = []): void {
    this.drop(saved, inUse, false)
  }

  // The editor left: everything not in the last saved state goes, and so does anything uploaded from now on.
  close(saved: ImageIds): void {
    this.drop(saved, [], true)
    this.closed = true
  }

  // StrictMode remounts the editor after a simulated unmount.
  reopen(): void {
    this.closed = false
  }

  private drop(saved: ImageIds, inUse: ImageIds, evenUnseen: boolean): void {
    const keep = new Set([...saved, ...inUse])
    for (const [id, { hash, inDraft }] of this.uploads) {
      if (keep.has(id) || !(inDraft || evenUnseen)) continue
      this.uploads.delete(id)
      this.delete(hash)
    }
  }

  private delete(hash: Hash): void {
    // Fire-and-forget: a failure leaves the image to the server's orphan cleanup.
    this.remove(hash).catch(() => {})
  }
}

export const imageIdsOf = (draft: { mainImage: ImageRef | null; images: ImageRef[] }): ImageId[] => [
  ...(draft.mainImage ? [draft.mainImage.id] : []),
  ...draft.images.map((image) => image.id),
]
