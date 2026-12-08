import { describe, expect, it } from 'vitest'
import { ApiError, NETWORK_ERROR_TEXT, NetworkError, SERVER_ERROR_TEXT } from '../api/http'
import { errorMessage, userErrorText } from './errorMessage'

describe('errorMessage', () => {
  it('uses the message of an Error', () => {
    expect(errorMessage(new Error('offline'), 'Fehler')).toBe('offline')
  })

  it('uses a thrown non-blank string', () => {
    expect(errorMessage('kaputt', 'Fehler')).toBe('kaputt')
  })

  it.each([
    ['an Error without message', new Error('')],
    ['an Error with a blank message', new Error('  ')],
    ['a blank string', ' '],
    ['undefined', undefined],
    ['null', null],
    ['an object', { status: 500 }],
  ])('falls back for %s', (_name, value) => {
    expect(errorMessage(value, 'Fehler')).toBe('Fehler')
  })

  it('never shows a bare HTTP status', () => {
    expect(errorMessage(new ApiError('HTTP 500', 500), 'Fehler')).toBe(SERVER_ERROR_TEXT)
    // A failed token refresh rethrows the fallback as a plain Error.
    expect(errorMessage(new Error('HTTP 502'), 'Fehler')).toBe(SERVER_ERROR_TEXT)
  })

  it('says the server is unreachable for a network error', () => {
    expect(errorMessage(new NetworkError(new TypeError('Failed to fetch')), 'Fehler')).toBe(NETWORK_ERROR_TEXT)
  })

  it('passes a message from the backend through', () => {
    expect(errorMessage(new ApiError('Titel fehlt', 422, 'validation', true), 'Fehler')).toBe('Titel fehlt')
    expect(errorMessage(new ApiError('HTTP 500 beim Speichern', 500), 'Fehler')).toBe('HTTP 500 beim Speichern')
  })
})

describe('userErrorText', () => {
  it('maps transport errors and leaves nothing for an empty value', () => {
    expect(userErrorText(new ApiError('HTTP 404', 404))).toBe(SERVER_ERROR_TEXT)
    expect(userErrorText(new Error('boom'))).toBe('boom')
    expect(userErrorText(undefined)).toBeUndefined()
    expect(userErrorText(null)).toBeUndefined()
  })
})
