import { foodly } from '../../api'

// Router state from the guard to /login after an expired session. Router state, not a URL parameter, so
// the hint doesn't come back from a bookmark or shared link.
export type LoginState = { expired?: boolean; email?: string }

// For a way to /login where the session may have ended just now. undefined: it didn't end by itself.
export function expiredLoginState(): LoginState | undefined {
  const end = foodly.auth.sessionEnd()
  return end?.reason === 'expired' ? { expired: true, email: end.email } : undefined
}

// history.state can hold anything (another app version, a manual pushState), so check the shape.
export function readLoginState(state: unknown): LoginState {
  if (typeof state !== 'object' || state === null) return {}
  const { expired, email } = state as Record<string, unknown>
  return { expired: expired === true, email: typeof email === 'string' ? email : undefined }
}
