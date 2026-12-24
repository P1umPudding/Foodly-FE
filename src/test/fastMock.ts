import { vi } from 'vitest'

// The mock server waits 250 ms per request; a test with dozens of them runs them without the wait. Undone by
// vi.restoreAllMocks().
export function skipMockLatency(): void {
  const real = globalThis.setTimeout
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void) => real(run, 0)) as typeof setTimeout)
}
