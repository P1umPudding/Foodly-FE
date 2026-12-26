// A request whose refresh keeps what is shown until the new answer arrives, and keeps it if that fails: the planner
// refreshes whenever it comes back (useOnReturn), and that must not flash the skeleton. Only a new `key` or a retry after
// an error starts from 'loading'.
import { useCallback, useEffect, useRef, useState } from 'react'
import { toError } from '../lib/toError'

type State<T> =
  | { key: string; status: 'loading'; data: null; error: null }
  | { key: string; status: 'ready'; data: T; error: null }
  | { key: string; status: 'error'; data: null; error: Error }

const loading = <T>(key: string): State<T> => ({ key, status: 'loading', data: null, error: null })

export function useKeptRequest<T>(key: string, load: () => Promise<T>) {
  const [state, setState] = useState<State<T>>(() => loading(key))
  const [nonce, setNonce] = useState(0)
  const reload = useCallback(() => setNonce((n) => n + 1), [])
  // Loads under way when `change` was called would bring back what it replaced.
  const changes = useRef(0)
  // Shows a change at once; the caller loads again when the server has it.
  const change = useCallback((next: (data: T) => T) => {
    changes.current++
    setState((s) => (s.status === 'ready' ? { ...s, data: next(s.data) } : s))
  }, [])
  // `key` names everything `load` depends on.
  const latestLoad = useRef(load)
  latestLoad.current = load

  useEffect(() => {
    let active = true
    const before = changes.current
    const kept = (s: State<T>) => s.key === key && s.status === 'ready'
    setState((s) => (kept(s) ? s : loading(key)))
    latestLoad.current().then(
      (data) => {
        if (!active) return
        const outdated = changes.current !== before
        setState((s) => (outdated && kept(s) ? s : { key, status: 'ready', data, error: null }))
      },
      (error: unknown) => {
        if (active) setState((s) => (kept(s) ? s : { key, status: 'error', data: null, error: toError(error) }))
      },
    )
    return () => {
      active = false
    }
  }, [key, nonce])

  return { ...(state.key === key ? state : loading<T>(key)), reload, change }
}
