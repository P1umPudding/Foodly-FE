// The user asked the system for less motion (`prefers-reduced-motion: reduce`); without matchMedia, assume not.
export function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
