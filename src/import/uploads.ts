// Shared by the bulk import and the editor's Anlegen of an imported recipe (#647).
import { ApiError } from '../api/http'

// Many images or recipes can run into the server's rate limit: 429 means nothing happened, so the same call goes again
// a little later.
export async function patiently<T>(call: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  for (const seconds of [5, 15, 45]) {
    try {
      return await call()
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 429)) throw e
      await pause(seconds * 1000, signal)
    }
  }
  return call()
}

async function pause(ms: number, signal?: AbortSignal) {
  // Aborted while the call ran: its listener would never fire.
  signal?.throwIfAborted()
  await new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal?.addEventListener('abort', done, { once: true })
  })
  signal?.throwIfAborted()
}

// The server's answer to this very image (too large, wrong type): the recipe goes without it. Anything else, such as a
// dead connection, would hit the next image too, so nothing is created and the user can try again.
export const refused = (e: unknown) =>
  e instanceof ApiError && e.status >= 400 && e.status < 500 && ![401, 429].includes(e.status)
