// The mock's admin routes follow Backend #602 (#603): user 1 is the admin, lists page by 20, the rules answer 422/409.
import { describe, expect, it } from 'vitest'
import { CURRENT_USER_ID, mockRequest } from './index'
import { normalizeUnit } from '../glossary/units'
import type {
  AdminGroup,
  AdminIngredientText,
  AdminIngredientUsage,
  AdminInvite,
  AdminUser,
  Ingredient,
  User,
} from '../api/protocol'
import type { AdminPage } from '../api/admin'

const call = <T>(type: string, payload?: unknown) => mockRequest(type, payload) as Promise<T>

describe('mock admin', () => {
  it('makes the current user admin in /users/me', async () => {
    expect((await call<User>('me')).isAdmin).toBe(true)
  })

  it('pages people by 20 and searches name and email', async () => {
    const first = await call<AdminPage<AdminUser>>('admin.users.list', { q: '', page: 1 })
    expect(first.items).toHaveLength(20)
    expect(first.cursor).toBe(2)
    expect(first.items[0]).toMatchObject({ id: CURRENT_USER_ID, isAdmin: true, email: 'kolja@example.com' })
    const second = await call<AdminPage<AdminUser>>('admin.users.list', { q: '', page: 2 })
    expect(second.cursor).toBeNull()
    const hit = await call<AdminPage<AdminUser>>('admin.users.list', { q: 'MARA@', page: 1 })
    expect(hit.items.map((u) => u.name)).toEqual(['Mara'])
  })

  it('keeps its test people out of the rest of the mock', async () => {
    await call('admin.users.list', { q: '', page: 1 })
    expect((await call<User[]>('users.search', { q: 'Testperson' })).length).toBe(0)
  })

  it('refuses a taken email (409) and disabling oneself (422)', async () => {
    await expect(
      mockRequest('admin.users.update', { id: 2, patch: { email: 'Jonas@example.com' } }),
    ).rejects.toMatchObject({
      status: 409,
    })
    await expect(mockRequest('admin.users.disable', { id: CURRENT_USER_ID })).rejects.toMatchObject({ status: 422 })
    const disabled = await call<AdminUser>('admin.users.disable', { id: 3 })
    expect(disabled.disabledAt).not.toBeNull()
    expect((await call<AdminUser>('admin.users.enable', { id: 3 })).disabledAt).toBeNull()
  })

  it('makes only a member the owner; the old owner stays a member', async () => {
    await expect(mockRequest('admin.groups.owner', { id: 3, userId: 1 })).rejects.toMatchObject({ status: 422 })
    const moved = await call<AdminGroup>('admin.groups.owner', { id: 3, userId: 2 })
    expect(moved).toMatchObject({ ownerId: 2, memberIds: [3] })
  })

  it('creates 1–20 codes and deletes only unused ones', async () => {
    await expect(mockRequest('admin.invites.create', { input: { count: 21 } })).rejects.toMatchObject({ status: 422 })
    const [created] = await call<AdminInvite[]>('admin.invites.create', { input: { count: 1, note: 'WG' } })
    expect(created).toMatchObject({ note: 'WG', usedBy: null })
    const used = (await call<AdminInvite[]>('admin.invites.list')).find((i) => i.usedAt !== null)!
    await expect(mockRequest('admin.invites.delete', { code: used.code })).rejects.toMatchObject({ status: 409 })
    await call('admin.invites.delete', { code: created.code.toLowerCase() })
    expect((await call<AdminInvite[]>('admin.invites.list')).some((i) => i.code === created.code)).toBe(false)
  })

  // The backend's match key, `lower(regexp_replace(btrim(text), '\s+', ' ', 'g'))`: btrim takes spaces only.
  const sqlKey = (text: string) =>
    text
      .replace(/^ +| +$/g, '')
      .replace(/\s+/g, ' ')
      .toLowerCase()

  it('serves free texts whose keys follow the backend’s match key, one per key', async () => {
    const texts = await call<AdminIngredientText[]>('admin.ingredients.texts')
    expect(texts.length).toBeGreaterThan(15)
    for (const t of texts) expect(t.key).toBe(sqlKey(t.text))
    expect(sqlKey(' Salz und  Pfeffer ')).toBe('salz und pfeffer')
    expect(new Set(texts.map((t) => t.key)).size).toBe(texts.length)
    expect(texts.every((t) => t.units.length <= 3 && t.recipes <= t.lines)).toBe(true)
    // Units come normalised like normalizeUnit (spec, „Wire-Typen“).
    for (const { unit } of texts.flatMap((t) => t.units)) if (unit !== null) expect(unit).toBe(normalizeUnit(unit))
  })

  it('serves the use of catalog entries the mock catalog has', async () => {
    const usage = await call<AdminIngredientUsage[]>('admin.ingredients.usage')
    const catalog = await call<Ingredient[]>('ingredients.list')
    expect(usage.length).toBeGreaterThanOrEqual(30)
    const ids = new Set(catalog.map((i) => i.id))
    for (const u of usage) {
      expect(ids.has(u.ingredientId)).toBe(true)
      expect(u.lines).toBeGreaterThan(0)
    }
  })
})
