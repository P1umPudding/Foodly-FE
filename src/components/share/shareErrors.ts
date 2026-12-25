import { ApiError } from '../../api/http'

export const SHARE_OFFLINE_HINT = 'Teilen geht nur online.'

// The right to share is gone, or what is shared is no longer there: trying again can't help.
export const isDenied = (e: unknown): boolean => e instanceof ApiError && (e.status === 403 || e.status === 404)
