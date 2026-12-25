// The list state of a dialog (#899): lives and dies with it, so neither the URL nor what /recipes opens with changes.
import { useCallback, useState } from 'react'
import { DEFAULT_STATE, clearedState, type ListState } from './state'

export function useLocalListState() {
  const [state, setState] = useState<ListState>({ ...DEFAULT_STATE, grouped: false })
  const set = useCallback((patch: Partial<ListState>) => setState((s) => ({ ...s, ...patch })), [])
  const clear = useCallback(() => setState(clearedState), [])
  return { state, set, clear }
}
