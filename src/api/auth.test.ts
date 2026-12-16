import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jwt, jsonResponse, seedSession, storedSession } from '../test/auth'

type Auth = typeof import('./auth')

let auth: Auth
let unsubscribes: Array<() => void> = []
const subscribe = (listener: Parameters<Auth['subscribe']>[0]) => unsubscribes.push(auth.subscribe(listener))

beforeEach(async () => {
  vi.resetModules()
  auth = await import('./auth')
})

afterEach(() => {
  unsubscribes.forEach((unsubscribe) => unsubscribe())
  unsubscribes = []
  vi.restoreAllMocks()
  localStorage.clear()
  Reflect.deleteProperty(navigator, 'locks')
})

const isRefresh = (url: unknown) => String(url).endsWith('/auth/refresh')

function mockRefresh(respond: () => Promise<Response> | Response) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    if (isRefresh(url)) return respond()
    throw new Error(`unexpected fetch ${String(url)}`)
  })
}

const refreshCalls = (spy: ReturnType<typeof mockRefresh>) => spy.mock.calls.filter(([url]) => isRefresh(url))

describe('stored session', () => {
  it('reads a valid session and exposes only the user id', () => {
    seedSession({ userId: 4 })
    expect(auth.session()).toEqual({ userId: 4 })
  })

  it('treats missing, corrupt or incomplete storage as signed out', () => {
    expect(auth.session()).toBeNull()
    localStorage.setItem('foodly.auth', '{not json')
    expect(auth.session()).toBeNull()
    localStorage.setItem('foodly.auth', JSON.stringify({ accessToken: 'a', userId: 1 }))
    expect(auth.session()).toBeNull()
  })

  it('keeps the same snapshot object across a token refresh', async () => {
    seedSession({ accessToken: jwt(-60) })
    const before = auth.session()
    mockRefresh(() => jsonResponse(200, { accessToken: jwt(900), refreshToken: 'r2' }))
    await auth.getAccessToken()
    expect(storedSession()?.refreshToken).toBe('r2')
    expect(auth.session()).toBe(before)
  })
})

describe('getAccessToken', () => {
  it('returns null without a session and sends nothing', async () => {
    const spy = vi.spyOn(globalThis, 'fetch')
    await expect(auth.getAccessToken()).resolves.toBeNull()
    expect(spy).not.toHaveBeenCalled()
  })

  it('returns a token that is valid for more than 30 s without a request', async () => {
    const token = jwt(120)
    seedSession({ accessToken: token })
    const spy = vi.spyOn(globalThis, 'fetch')
    await expect(auth.getAccessToken()).resolves.toBe(token)
    expect(spy).not.toHaveBeenCalled()
  })

  it('decodes base64url payloads (- and _)', async () => {
    // "?>" and "~~~" encode to "_" / "-" in base64url
    const token = jwt(120, { pad: '?>?>~~~' })
    expect(token.split('.')[1]).toMatch(/[-_]/)
    seedSession({ accessToken: token })
    const spy = vi.spyOn(globalThis, 'fetch')
    await expect(auth.getAccessToken()).resolves.toBe(token)
    expect(spy).not.toHaveBeenCalled()
  })

  it('refreshes a token that expires within 30 s and stores the rotated pair', async () => {
    seedSession({ accessToken: jwt(10), refreshToken: 'r1', userId: 3 })
    const fresh = jwt(900)
    const spy = mockRefresh(() => jsonResponse(200, { accessToken: fresh, refreshToken: 'r2' }))
    await expect(auth.getAccessToken()).resolves.toBe(fresh)
    const [, init] = refreshCalls(spy)[0]
    expect(init?.method).toBe('POST')
    expect(init?.body).toBe(JSON.stringify({ refreshToken: 'r1' }))
    expect(new Headers(init?.headers).get('Authorization')).toBeNull()
    expect(storedSession()).toEqual({ accessToken: fresh, refreshToken: 'r2', userId: 3 })
  })

  it('treats a token without a readable exp as expired', async () => {
    seedSession({ accessToken: 'not-a-jwt' })
    const spy = mockRefresh(() => jsonResponse(200, { accessToken: jwt(900), refreshToken: 'r2' }))
    await auth.getAccessToken()
    expect(refreshCalls(spy)).toHaveLength(1)
  })

  it('shares one refresh between parallel callers', async () => {
    seedSession({ accessToken: jwt(-60) })
    const fresh = jwt(900)
    const spy = mockRefresh(() => jsonResponse(200, { accessToken: fresh, refreshToken: 'r2' }))
    const tokens = await Promise.all([auth.getAccessToken(), auth.getAccessToken()])
    expect(tokens).toEqual([fresh, fresh])
    expect(refreshCalls(spy)).toHaveLength(1)
  })

  it('on a failed refresh (429, network) keeps the session and sends the old token for the server to judge', async () => {
    const almost = jwt(10)
    seedSession({ accessToken: almost })
    const spy = mockRefresh(() => jsonResponse(429, { error: { code: 'TOO_MANY_REQUESTS', message: 'slow down' } }))
    await expect(auth.getAccessToken()).resolves.toBe(almost)

    // a skewed local clock can make a token the server still accepts look expired
    const expired = jwt(-60)
    seedSession({ accessToken: expired })
    await expect(auth.getAccessToken()).resolves.toBe(expired)
    expect(auth.session()).not.toBeNull()

    // the failed refresh is not cached: the next call tries again
    spy.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')))
    await expect(auth.getAccessToken()).resolves.toBe(expired)
    expect(refreshCalls(spy)).toHaveLength(3)
  })

  it("does not hand out another user's token signed in while the refresh ran", async () => {
    seedSession({ accessToken: jwt(-60), refreshToken: 'r1', userId: 1 })
    mockRefresh(() => {
      seedSession({ refreshToken: 'r-other', userId: 2 })
      return jsonResponse(200, { accessToken: jwt(900), refreshToken: 'r2' })
    })
    await expect(auth.getAccessToken()).resolves.toBeNull()
    expect(storedSession()).toMatchObject({ refreshToken: 'r-other', userId: 2 })
  })

  it('ends the session as expired when the refresh token is rejected', async () => {
    seedSession({ accessToken: jwt(-60) })
    mockRefresh(() => jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'expired' } }))
    const listener = vi.fn()
    subscribe(listener)
    await expect(auth.getAccessToken()).resolves.toBeNull()
    expect(storedSession()).toBeNull()
    expect(listener).toHaveBeenCalledWith(null, { type: 'signed-out', reason: 'expired' })
  })

  it('adopts a token another tab rotated meanwhile instead of signing out on 401', async () => {
    seedSession({ accessToken: jwt(-60), refreshToken: 'r1' })
    const otherTab = jwt(900)
    mockRefresh(() => {
      seedSession({ accessToken: otherTab, refreshToken: 'r-other' })
      return jsonResponse(401, {})
    })
    await expect(auth.getAccessToken()).resolves.toBe(otherTab)
    expect(storedSession()?.refreshToken).toBe('r-other')
  })

  it('does not bring the session back when sign-out happens during a refresh', async () => {
    seedSession({ accessToken: jwt(-60) })
    let answer: (res: Response) => void = () => {}
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) =>
      isRefresh(url) ? new Promise<Response>((resolve) => (answer = resolve)) : Promise.resolve(jsonResponse(204)),
    )
    const pending = auth.getAccessToken()
    await vi.waitFor(() => expect(globalThis.fetch).toHaveBeenCalled())
    void auth.signOut()
    const dropped = jwt(900)
    answer(jsonResponse(200, { accessToken: dropped, refreshToken: 'r2' }))
    await expect(pending).resolves.toBeNull()
    expect(storedSession()).toBeNull()
    // the dropped rotated pair is revoked, not left valid on the server
    const revoke = vi.mocked(globalThis.fetch).mock.lastCall
    expect(String(revoke?.[0])).toMatch(/\/auth\/logout$/)
    expect(new Headers(revoke?.[1]?.headers).get('Authorization')).toBe(`Bearer ${dropped}`)
    expect(revoke?.[1]?.body).toBe(JSON.stringify({ refreshToken: 'r2' }))
  })
})

describe('refresh across a user switch', () => {
  it('does not join a pending refresh of the previous user', async () => {
    seedSession({ accessToken: jwt(-60), refreshToken: 'r-a', userId: 1 })
    const answers: Array<(res: Response) => void> = []
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => new Promise<Response>((resolve) => answers.push(resolve)))
    const forA = auth.getAccessToken()
    await vi.waitFor(() => expect(answers).toHaveLength(1))

    seedSession({ accessToken: jwt(-60), refreshToken: 'r-b', userId: 2 })
    const forB = auth.getAccessToken()
    await vi.waitFor(() => expect(answers).toHaveLength(2))
    expect(spy.mock.calls[1][1]?.body).toBe(JSON.stringify({ refreshToken: 'r-b' }))

    const freshB = jwt(900)
    answers[1](jsonResponse(200, { accessToken: freshB, refreshToken: 'r-b2' }))
    await expect(forB).resolves.toBe(freshB)
    answers[0](jsonResponse(200, { accessToken: jwt(900), refreshToken: 'r-a2' }))
    await expect(forA).resolves.toBeNull()
    expect(storedSession()).toMatchObject({ refreshToken: 'r-b2', userId: 2 })
  })
})

describe('Web Locks across tabs', () => {
  it('uses the token another tab refreshed while this one waited for the lock', async () => {
    seedSession({ accessToken: jwt(-60), refreshToken: 'r1' })
    const otherTab = jwt(900)
    const request = vi.fn(async (_name: string, callback: () => Promise<unknown>) => {
      seedSession({ accessToken: otherTab, refreshToken: 'r2' })
      return callback()
    })
    Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true })
    const spy = vi.spyOn(globalThis, 'fetch')

    await expect(auth.getAccessToken()).resolves.toBe(otherTab)
    expect(request).toHaveBeenCalledWith('foodly-auth-refresh', expect.any(Function))
    expect(spy).not.toHaveBeenCalled()
  })

  it('refreshes inside the lock when no other tab did', async () => {
    seedSession({ accessToken: jwt(-60) })
    const request = vi.fn((_name: string, callback: () => Promise<unknown>) => callback())
    Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true })
    const fresh = jwt(900)
    const spy = mockRefresh(() => jsonResponse(200, { accessToken: fresh, refreshToken: 'r2' }))

    await expect(auth.getAccessToken()).resolves.toBe(fresh)
    expect(request).toHaveBeenCalledTimes(1)
    expect(refreshCalls(spy)).toHaveLength(1)
  })
})

describe('subscribe', () => {
  const storageEvent = () => window.dispatchEvent(new StorageEvent('storage', { key: 'foodly.auth' }))

  it('follows sign-in and sign-out in another tab', () => {
    const listener = vi.fn()
    const unsubscribe = auth.subscribe(listener)
    unsubscribes.push(unsubscribe)

    seedSession({ userId: 2 })
    storageEvent()
    expect(listener).toHaveBeenLastCalledWith({ userId: 2 }, undefined)

    localStorage.removeItem('foodly.auth')
    storageEvent()
    expect(listener).toHaveBeenLastCalledWith(null, { type: 'signed-out', reason: 'signed-out' })

    unsubscribe()
    seedSession({ userId: 5 })
    storageEvent()
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('ignores other keys and token-only changes', () => {
    seedSession({ userId: 2, refreshToken: 'r1' })
    const listener = vi.fn()
    subscribe(listener)
    window.dispatchEvent(new StorageEvent('storage', { key: 'foodly.stub.ratings' }))
    seedSession({ userId: 2, refreshToken: 'r2' })
    storageEvent()
    expect(listener).not.toHaveBeenCalled()
  })
})

describe('signIn / signUp / signOut', () => {
  const user = { id: 7, name: 'Kim', profilePicture: null }

  it('signIn stores the session from the login response', async () => {
    const token = jwt(900)
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(jsonResponse(200, { user, accessToken: token, refreshToken: 'r1' }))
    const listener = vi.fn()
    subscribe(listener)

    await expect(auth.signIn('kim@example.com', 'password123')).resolves.toEqual({ userId: 7 })
    const [url, init] = spy.mock.calls[0]
    expect(String(url)).toMatch(/\/auth\/login$/)
    expect(init?.body).toBe(JSON.stringify({ email: 'kim@example.com', password: 'password123' }))
    expect(new Headers(init?.headers).get('Authorization')).toBeNull()
    expect(storedSession()).toEqual({ accessToken: token, refreshToken: 'r1', userId: 7, email: 'kim@example.com' })
    expect(listener).toHaveBeenCalledWith({ userId: 7 }, undefined)
  })

  it('signIn over an existing session revokes the replaced pair', async () => {
    const old = seedSession({ refreshToken: 'r-old', userId: 3 })
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse(200, { user, accessToken: jwt(900), refreshToken: 'r1' }))
      .mockResolvedValue(jsonResponse(204))
    await auth.signIn('kim@example.com', 'password123')
    const [url, init] = spy.mock.calls[1]
    expect(String(url)).toMatch(/\/auth\/logout$/)
    expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${old.accessToken}`)
    expect(init?.body).toBe(JSON.stringify({ refreshToken: 'r-old' }))
    expect(storedSession()?.userId).toBe(7)
  })

  it('signIn throws the backend message and stores nothing', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' } }),
    )
    await expect(auth.signIn('kim@example.com', 'wrong')).rejects.toThrow('Invalid credentials')
    expect(storedSession()).toBeNull()
  })

  it.each([
    [401, 'UNAUTHORIZED'],
    [409, 'CONFLICT'],
    [422, 'VALIDATION_ERROR'],
    [429, 'TOO_MANY_REQUESTS'],
    [403, 'INVITE_INVALID'],
    [403, 'REGISTRATION_CLOSED'],
  ])('keeps status %i and the error code on a failed sign-in', async (status, code) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(status, { error: { code, message: 'nope' } }))
    await expect(auth.signUp('Kim', 'kim@example.com', 'password123', 'K7M2QX9PAB')).rejects.toMatchObject({
      name: 'ApiError',
      status,
      code,
      message: 'nope',
      fromBody: true,
    })
  })

  it('falls back to the status when the error body is not JSON', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 502,
      json: () => Promise.reject(new SyntaxError('not json')),
    } as unknown as Response)
    await expect(auth.signIn('kim@example.com', 'pw')).rejects.toMatchObject({
      status: 502,
      message: 'HTTP 502',
      fromBody: false,
    })
  })

  it('signUp posts to /auth/register with the invite code and signs in', async () => {
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(jsonResponse(201, { user, accessToken: jwt(900), refreshToken: 'r1' }))
    await expect(auth.signUp('Kim', 'kim@example.com', 'password123', 'K7M2QX9PAB')).resolves.toEqual({ userId: 7 })
    const [url, init] = spy.mock.calls[0]
    expect(String(url)).toMatch(/\/auth\/register$/)
    expect(init?.body).toBe(
      JSON.stringify({ name: 'Kim', email: 'kim@example.com', password: 'password123', inviteCode: 'K7M2QX9PAB' }),
    )
  })

  it('signOut sends the logout with bearer and refresh token, then clears', async () => {
    const token = jwt(900)
    seedSession({ accessToken: token, refreshToken: 'r1' })
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(204))
    const listener = vi.fn()
    subscribe(listener)

    await auth.signOut()
    const [url, init] = spy.mock.calls[0]
    expect(String(url)).toMatch(/\/auth\/logout$/)
    expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${token}`)
    expect(init?.body).toBe(JSON.stringify({ refreshToken: 'r1' }))
    expect(storedSession()).toBeNull()
    expect(listener).toHaveBeenCalledWith(null, { type: 'signed-out', reason: 'signed-out' })
  })

  it('signOut clears the session even when the logout request fails', async () => {
    seedSession()
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(auth.signOut()).resolves.toBeUndefined()
    expect(storedSession()).toBeNull()
  })
})

describe('sessionEnd', () => {
  const storageEvent = () => window.dispatchEvent(new StorageEvent('storage', { key: 'foodly.auth' }))
  const user = { id: 7, name: 'Kim', profilePicture: null }

  it('keeps the e-mail across a refresh', async () => {
    seedSession({ accessToken: jwt(-60), refreshToken: 'r1', email: 'kim@example.com' })
    mockRefresh(() => jsonResponse(200, { accessToken: jwt(900), refreshToken: 'r2' }))
    await auth.getAccessToken()
    expect(storedSession()).toMatchObject({ refreshToken: 'r2', email: 'kim@example.com' })
  })

  it('is expired with the e-mail when the refresh token is rejected', async () => {
    seedSession({ accessToken: jwt(-60), email: 'kim@example.com' })
    mockRefresh(() => jsonResponse(401, {}))
    await auth.getAccessToken()
    expect(auth.sessionEnd()).toEqual({ reason: 'expired', email: 'kim@example.com' })
  })

  it('is expired when a request is still rejected after the refresh', () => {
    const { accessToken } = seedSession({ email: 'kim@example.com' })
    auth.expireIfCurrent(accessToken)
    expect(auth.sessionEnd()).toEqual({ reason: 'expired', email: 'kim@example.com' })
  })

  it('is signed-out after signOut and cleared by the next sign-in', async () => {
    seedSession()
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse(204))
      .mockResolvedValue(jsonResponse(200, { user, accessToken: jwt(900), refreshToken: 'r1' }))
    await auth.signOut()
    expect(auth.sessionEnd()).toEqual({ reason: 'signed-out' })
    await auth.signIn('kim@example.com', 'password123')
    expect(auth.sessionEnd()).toBeNull()
  })

  it('stays empty for a sign-out in another tab and clears on a sign-in there', async () => {
    seedSession()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(204))
    subscribe(() => {})
    await auth.signOut()
    seedSession({ userId: 2 })
    storageEvent()
    expect(auth.sessionEnd()).toBeNull()
    localStorage.removeItem('foodly.auth')
    storageEvent()
    expect(auth.sessionEnd()).toBeNull()
  })
})

describe('changePassword (#579)', () => {
  const isPassword = (url: unknown) => String(url).endsWith('/auth/password')
  const isLogout = (url: unknown) => String(url).endsWith('/auth/logout')
  const user = (id: number) => ({ id, name: 'Kim', profilePicture: null })

  it('replaces the stored session with the new pair and keeps the e-mail', async () => {
    const old = seedSession({ refreshToken: 'r1', email: 'kim@example.org' })
    const fresh = jwt(900)
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(jsonResponse(200, { accessToken: fresh, refreshToken: 'r2', user: user(1) }))
    const listener = vi.fn()
    subscribe(listener)

    await auth.changePassword('alt-passwort', 'neues-passwort')

    expect(storedSession()).toEqual({ accessToken: fresh, refreshToken: 'r2', userId: 1, email: 'kim@example.org' })
    const [url, init] = spy.mock.calls[0]
    expect(isPassword(url)).toBe(true)
    expect(init?.headers).toMatchObject({ Authorization: `Bearer ${old.accessToken}` })
    expect(JSON.parse(String(init?.body))).toEqual({ currentPassword: 'alt-passwort', newPassword: 'neues-passwort' })
    // The old pair is already dead on the server: no logout for it.
    expect(spy.mock.calls.some(([u]) => isLogout(u))).toBe(false)
    expect(listener).not.toHaveBeenCalledWith(null, expect.anything())
    expect(auth.session()).toEqual({ userId: 1 })
  })

  it.each([
    [403, 'PASSWORD_INVALID'],
    [401, 'UNAUTHORIZED'],
  ])('leaves the session alone on %i: no refresh, no sign-out', async (status, code) => {
    const old = seedSession({ refreshToken: 'r1' })
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(jsonResponse(status, { error: { code, message: 'nope' } }))
    const listener = vi.fn()
    subscribe(listener)

    await expect(auth.changePassword('falsch', 'neues-passwort')).rejects.toMatchObject({ status, code })

    expect(storedSession()).toEqual(old)
    expect(spy).toHaveBeenCalledTimes(1)
    expect(listener).not.toHaveBeenCalled()
    expect(auth.sessionEnd()).toBeNull()
  })

  it('revokes the new pair instead of storing it when signed out meanwhile', async () => {
    seedSession({ refreshToken: 'r1' })
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (isPassword(url)) {
        localStorage.removeItem('foodly.auth')
        return jsonResponse(200, { accessToken: jwt(900), refreshToken: 'r2', user: user(1) })
      }
      return jsonResponse(204)
    })

    await auth.changePassword('alt-passwort', 'neues-passwort')

    expect(storedSession()).toBeNull()
    const logout = spy.mock.calls.find(([u]) => isLogout(u))
    expect(JSON.parse(String(logout?.[1]?.body))).toEqual({ refreshToken: 'r2' })
  })

  it('sends under the refresh lock with the token stored by then', async () => {
    seedSession({ refreshToken: 'r1' })
    const otherTab = jwt(900)
    const request = vi.fn(async (_name: string, callback: () => Promise<unknown>) => {
      seedSession({ accessToken: otherTab, refreshToken: 'r-other' })
      return callback()
    })
    Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true })
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(jsonResponse(200, { accessToken: jwt(900), refreshToken: 'r2', user: user(1) }))

    await auth.changePassword('alt-passwort', 'neues-passwort')

    expect(request).toHaveBeenCalledWith('foodly-auth-refresh', expect.any(Function))
    expect(spy.mock.calls[0][1]?.headers).toMatchObject({ Authorization: `Bearer ${otherTab}` })
    expect(storedSession()?.refreshToken).toBe('r2')
  })

  it('sends nothing without a session', async () => {
    const spy = vi.spyOn(globalThis, 'fetch')
    await expect(auth.changePassword('a', 'b')).rejects.toThrow()
    expect(spy).not.toHaveBeenCalled()
  })
})

describe('changePassword without Web Locks', () => {
  it("waits for this tab's running refresh and sends the refreshed token", async () => {
    seedSession({ accessToken: jwt(-60), refreshToken: 'r1' })
    const refreshed = jwt(900)
    let finishRefresh: (r: Response) => void = () => {}
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (String(url).endsWith('/auth/refresh')) return new Promise((resolve) => (finishRefresh = resolve))
      return Promise.resolve(
        jsonResponse(200, {
          accessToken: jwt(900),
          refreshToken: 'r3',
          user: { id: 1, name: 'K', profilePicture: null },
        }),
      )
    })
    const pending = auth.getAccessToken()
    const change = auth.changePassword('alt-passwort', 'neues-passwort')
    finishRefresh(jsonResponse(200, { accessToken: refreshed, refreshToken: 'r2' }))
    await Promise.all([pending, change])

    const passwordCall = spy.mock.calls.find(([u]) => String(u).endsWith('/auth/password'))
    expect(passwordCall?.[1]?.headers).toMatchObject({ Authorization: `Bearer ${refreshed}` })
    expect(spy.mock.calls.filter(([u]) => String(u).endsWith('/auth/refresh'))).toHaveLength(1)
    expect(storedSession()?.refreshToken).toBe('r3')
  })

  it('reports a lost answer as a NetworkError and keeps the session', async () => {
    const old = seedSession()
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(auth.changePassword('a', 'neues-passwort')).rejects.toMatchObject({ name: 'NetworkError' })
    expect(storedSession()).toEqual(old)
  })
})
