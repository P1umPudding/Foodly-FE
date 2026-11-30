// The photo of „Rezept aus Foto“ on its way to the editor (#400), when it should become the recipe image. A Blob of
// several MB doesn't belong in history state (it would outlive a reload and fill the session history), so it waits
// here and the router state carries only its id. A reload loses it on purpose: the editor then just goes without.

let handed: { id: string; photo: Blob } | null = null
let counter = 0

// One at a time: a newer photo replaces one that was never used.
export function handOverPhoto(photo: Blob): string {
  counter += 1
  const id = `photo-${Date.now()}-${counter}`
  handed = { id, photo }
  return id
}

// Not consuming: StrictMode runs a state initializer twice, and a failed Anlegen tries again.
export function handedPhoto(id: string): Blob | null {
  return handed !== null && handed.id === id ? handed.photo : null
}

export function releasePhoto(id: string) {
  if (handed !== null && handed.id === id) handed = null
}
