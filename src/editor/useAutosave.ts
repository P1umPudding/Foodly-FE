// Debounced background save with a single request in flight.
//
// Why single-flight + coalescing rather than one request per change: the save is
// PUT /recipes/{id}, a full replace. Two overlapping PUTs would race, and the
// loser's body — not the newest one — could land last. So at most one is in
// flight; anything typed meanwhile is folded into ONE follow-up carrying the
// newest value.

import { useCallback, useEffect, useRef, useState } from 'react'
import { toError } from '../lib/toError'

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'
export type SaveStatus = { state: SaveState; at: number | null; error: Error | null }

const IDLE: SaveStatus = { state: 'idle', at: null, error: null }

export function useAutosave<T>(
  value: T,
  save: (value: T) => Promise<unknown>,
  {
    enabled = true,
    delay = 800,
    onFlushError,
    onUnmountFlush,
  }: {
    enabled?: boolean
    delay?: number
    onFlushError?: (error: unknown) => void
    // Receives a promise that settles (never rejects) once the save chain started by
    // unmount has finished, so reads elsewhere can wait for it.
    onUnmountFlush?: (done: Promise<void>) => void
  } = {},
): { status: SaveStatus; retry: () => void; flush: () => Promise<void>; reset: () => void } {
  const [status, setStatus] = useState<SaveStatus>(IDLE)

  // Refs, not state: these drive an imperative timer/flight machine and must not
  // re-trigger the effect that schedules saves.
  const latest = useRef(value)
  const saveRef = useRef(save)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inFlight = useRef(false)
  const inFlightValue = useRef<T | null>(null) // only meaningful while inFlight is true
  const queued = useRef(false)
  const baseline = useRef(value) // the last value known to be persisted
  const wasEnabled = useRef(false)
  const enabledRef = useRef(enabled)
  const onFlushErrorRef = useRef(onFlushError)
  const onUnmountFlushRef = useRef(onUnmountFlush)
  // Flips false in the unmount-flush cleanup so a rejection that resolves after
  // that point knows there's no component left to carry status on.
  const mounted = useRef(true)
  // Mirrors status.state for the beforeunload listener, which is registered once
  // and so can't close over `status` directly.
  const statusRef = useRef<SaveState>('idle')
  // One shared deferred for every flush() caller: they all wait for the same chain.
  const waiter = useRef<{ promise: Promise<void>; resolve: () => void; reject: (e: unknown) => void } | null>(null)
  // The value the most recent save sent and how it ended, so settling can tell
  // "this exact value failed" from "a newer edit still needs saving".
  const lastAttempt = useRef<{ value: T; error: unknown } | null>(null)
  // Bumped by reset(): a flight started before it may still be on the wire, but how it ends no longer means anything
  // for the value now being edited, so it must neither report a status nor move the baseline.
  const generation = useRef(0)
  const flightGeneration = useRef(0) // the generation the flight in progress started in
  const staleFlight = () => inFlight.current && flightGeneration.current !== generation.current
  // An edit waiting behind a pre-reset flight: that flight never reports, so without this the status would sit at idle.
  const showWaiting = () => {
    if (staleFlight() && dirty()) updateStatus({ state: 'saving', at: null, error: null })
  }

  latest.current = value
  saveRef.current = save
  enabledRef.current = enabled
  onFlushErrorRef.current = onFlushError
  onUnmountFlushRef.current = onUnmountFlush

  const dirty = () => !Object.is(latest.current, baseline.current)

  const updateStatus = (next: SaveStatus) => {
    statusRef.current = next.state
    setStatus(next)
  }

  const run = useCallback(() => {
    if (inFlight.current) {
      queued.current = true
      showWaiting()
      return
    }
    const pending = latest.current
    const startedIn = generation.current
    flightGeneration.current = startedIn
    // Wrapped, since a rejection value may itself be undefined.
    let unmountedFailure: { error: unknown } | null = null
    inFlight.current = true
    inFlightValue.current = pending
    updateStatus({ state: 'saving', at: null, error: null })

    saveRef
      .current(pending)
      .then(() => {
        if (startedIn !== generation.current) return
        baseline.current = pending
        lastAttempt.current = { value: pending, error: null }
        updateStatus({ state: 'saved', at: Date.now(), error: null })
      })
      .catch((error: unknown) => {
        if (startedIn !== generation.current) return
        lastAttempt.current = { value: pending, error }
        // This fires asynchronously (after the await), so if unmount happened
        // in between, `mounted` is already false and there's no status to set.
        // Decided here, not in .finally: a failure while mounted already shows
        // as status 'error' and must not also reach onFlushError.
        if (mounted.current) updateStatus({ state: 'error', at: null, error: toError(error) })
        else unmountedFailure = { error }
      })
      .finally(() => {
        inFlight.current = false
        // Something changed while we were saving — fold it into one more save.
        // Skipped when the saved value is already the newest one (e.g. the
        // unmount flush queued behind a save of that same value).
        const followUp = queued.current && dirty()
        queued.current = false
        // After unmount `latest` is frozen, so no follow-up means this was the
        // chain's last save — only its failure means the newest value was lost.
        // Reported before settling, so onUnmountFlush's promise ends after it.
        if (unmountedFailure && !followUp) onFlushErrorRef.current?.(unmountedFailure.error)
        // An edit waiting behind a pre-reset flight showed 'saving'; reverted meanwhile, nothing follows to end that.
        if (startedIn !== generation.current && !followUp && mounted.current && statusRef.current === 'saving')
          updateStatus(IDLE)
        if (followUp) run()
        else settleWaiter()
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- settleWaiter reads refs only; run must keep a stable identity or the debounce effect re-arms on every render
  }, [])

  const ensureWaiter = () => {
    if (!waiter.current) {
      let resolve!: () => void
      let reject!: (e: unknown) => void
      const promise = new Promise<void>((res, rej) => {
        resolve = res
        reject = rej
      })
      waiter.current = { promise, resolve, reject }
    }
    return waiter.current.promise
  }

  // Runs after a flight with nothing queued. Also after unmount: a flush() caller
  // may still be awaiting, and its promise must not be left hanging. Reads refs
  // only, which is what makes calling it from the memoized `run` safe.
  const settleWaiter = () => {
    const w = waiter.current
    if (!w) return
    const done = (settle: () => void) => {
      waiter.current = null
      settle()
    }
    const attempt = lastAttempt.current
    if (!enabledRef.current || !dirty()) done(w.resolve)
    else if (attempt && attempt.error !== null && Object.is(attempt.value, latest.current))
      done(() => w.reject(attempt.error))
    else {
      // A newer edit than the last attempt (typed while waiting): save it now
      // instead of letting its debounce run.
      if (timer.current) {
        clearTimeout(timer.current)
        timer.current = null
      }
      run()
    }
  }

  useEffect(() => {
    // While disabled (a new recipe, or one still loading) the value is tracked but
    // never sent, so the moment autosave switches on it has nothing to catch up on.
    if (!enabled) {
      baseline.current = value
      wasEnabled.current = false
      return
    }

    // First enabled render: adopt what's there (the freshly loaded recipe) as the
    // baseline. Without this the null -> loaded transition reads as an edit and
    // every recipe would be re-saved the instant it's opened.
    //
    // Contract: consumers must not enable autosave until `value` holds its loaded
    // state — enable and the load must land in the same commit (both derived from
    // one state value), or the load will be mis-seen as an edit and saved back.
    // This hook can't tell "just loaded" from "just edited" on its own, so it isn't
    // enforced here.
    if (!wasEnabled.current) {
      wasEnabled.current = true
      baseline.current = value
      return
    }

    if (Object.is(value, baseline.current)) return // nothing new to persist

    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      // flush() or a follow-up may have persisted this value by the time the debounce fires.
      if (dirty()) run()
    }, delay)

    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [value, enabled, delay, run])

  // In-app navigation unmounts the editor; a pending debounce would silently drop
  // the last keystrokes, so fire it now. The PUT outlives the component, and the
  // page navigated to may already be fetching the same recipe: onUnmountFlush
  // hands out the whole chain (in-flight save + follow-up) so that read can wait.
  // This works because readers start their requests in effects, which run after
  // this cleanup in the same commit.
  useEffect(() => {
    // Re-arm on (re)mount: StrictMode dev double-invoke runs setup->cleanup->setup
    // reusing this ref, so without this the first cleanup leaves mounted stuck
    // false and a genuinely-mounted save failure would misroute to onFlushError.
    mounted.current = true
    return () => {
      mounted.current = false
      if (timer.current) {
        clearTimeout(timer.current)
        timer.current = null
      }
      // A save in flight still counts even when nothing newer is dirty: a read
      // started now could overtake it.
      if (!enabledRef.current || (!inFlight.current && !dirty())) return
      const chain = ensureWaiter()
      // A save already in flight can't be joined here — its .finally() is the
      // only place allowed to start the next one, so queue for it to pick up
      // latest.current instead of firing a second overlapping save. Only a newer
      // value is queued: re-sending the one in flight would, on failure, retry it
      // (a second toast) and keep the next page's read waiting twice. A failure
      // after this point reaches onFlushError via run()'s finally (mounted is
      // false), and only for the chain's last save.
      if (!inFlight.current) run()
      else if (!Object.is(latest.current, inFlightValue.current)) queued.current = true
      // Always handled, so a failed chain never leaks an unhandled rejection.
      const done = chain.catch(() => {})
      onUnmountFlushRef.current?.(done)
    }
  }, [run])

  // Closing the tab mid-save loses the change; warn while one is outstanding.
  // Registered once (not per status change) so the native listener isn't torn
  // down and re-added on every idle -> saving -> saved/error transition; the
  // ref-backed check below reads live state instead of a stale closure.
  useEffect(() => {
    const pendingWork = () => timer.current !== null || inFlight.current || statusRef.current === 'error'
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (pendingWork()) e.preventDefault()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])

  const retry = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    run()
  }, [run])

  // Saves whatever is pending right now and resolves once everything is persisted;
  // rejects if the newest value failed to save. Callers that must not move on with
  // a save outstanding (e.g. "Fertig" navigating to a page that re-fetches) await it.
  const flush = useCallback((): Promise<void> => {
    if (!enabledRef.current || (!inFlight.current && !dirty())) return Promise.resolve()
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    const promise = ensureWaiter()
    // Invariant: a waiter only exists while a flight is running — here and in the
    // unmount cleanup it is created right next to run() or a queued in-flight save
    // (run() sets inFlight synchronously), so that flight's .finally() is sure to settle it.
    if (!inFlight.current) run()
    else showWaiting()
    return promise
    // eslint-disable-next-line react-hooks/exhaustive-deps -- showWaiting reads refs only; flush keeps a stable identity like run
  }, [run])

  // Forgets everything pending: a scheduled save never runs, and a save in flight can't be called back but ends
  // silently. The current value becomes the baseline, so only edits made after this are saved. `inFlight` stays set
  // until that flight ends, keeping saves single-flight.
  const reset = useCallback(() => {
    generation.current++
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    queued.current = false
    baseline.current = latest.current
    lastAttempt.current = null
    const w = waiter.current
    waiter.current = null
    w?.resolve()
    updateStatus(IDLE)
  }, [])

  return { status, retry, flush, reset }
}
