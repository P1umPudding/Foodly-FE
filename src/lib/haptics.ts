import { reducedMotion } from './reducedMotion'

// A short tick for each step of a slider (#535). Only where the browser or WebView supports it, and never with
// reduced motion: there it would be motion the user asked to avoid.
export function tick(): void {
  if (typeof navigator.vibrate !== 'function' || reducedMotion()) return
  navigator.vibrate(5)
}
