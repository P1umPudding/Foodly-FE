// How cook mode shows the instructions (#894): step by step or all at once, and how large the step text is. Kept per
// device, so signing out keeps them too (KEEP in src/api/userStorage.ts).
import { useSyncExternalStore } from 'react'

export type CookView = 'steps' | 'all'
// 0–4, the middle one is the default size.
export const TEXT_SIZES = [0, 1, 2, 3, 4] as const
export type TextSize = (typeof TEXT_SIZES)[number]

const listeners = new Set<() => void>()

function setting<T extends string | number>(key: string, values: readonly T[], fallback: T) {
  // Where storage is blocked or full, the choice lasts until the page reloads.
  let unstored: T | null = null
  const get = (): T => {
    if (unstored !== null) return unstored
    try {
      const raw = localStorage.getItem(key)
      return values.find((v) => String(v) === raw) ?? fallback
    } catch {
      return fallback
    }
  }
  const set = (value: T) => {
    try {
      localStorage.setItem(key, String(value))
      unstored = null
    } catch {
      unstored = value
    }
    listeners.forEach((l) => l())
  }
  return { get, set }
}

const view = setting<CookView>('foodly.cook.view', ['steps', 'all'], 'steps')
const textSize = setting<TextSize>('foodly.cook.textSize', TEXT_SIZES, 2)

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const setCookView = view.set
export const setTextSize = textSize.set
export const useCookView = () => useSyncExternalStore(subscribe, view.get)
export const useTextSize = () => useSyncExternalStore(subscribe, textSize.get)
