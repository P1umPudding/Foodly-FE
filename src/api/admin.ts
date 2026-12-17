// The admin page's REST calls (Backend #602, `02_API_Design.md` §Admin); index.ts picks the branch (`foodly.admin`).

import { ApiError } from './http'
import { rest } from './rest'
import type {
  AdminGroup,
  AdminIngredientText,
  AdminIngredientUsage,
  AdminInvite,
  AdminInviteInput,
  AdminUser,
  AdminUserPatch,
  GroupId,
  PaginatedResponse,
  UserId,
} from './protocol'

export const ADMIN_PAGE_SIZE = 20

// One page of a searchable admin list; `cursor` is the next page or null.
export type AdminPage<T> = { items: T[]; cursor: number | null }

const pageQuery = (q: string, page: number) =>
  `?q=${encodeURIComponent(q.trim())}&page=${page}&limit=${ADMIN_PAGE_SIZE}`

const toPage = <T>(res: PaginatedResponse<T>): AdminPage<T> => ({
  items: res.data,
  cursor: res.cursor === null ? null : Number(res.cursor),
})

export const adminRest = {
  listUsers: (q: string, page: number): Promise<AdminPage<AdminUser>> =>
    rest.get<PaginatedResponse<AdminUser>>(`/admin/users${pageQuery(q, page)}`).then(toPage),
  updateUser: (id: UserId, patch: AdminUserPatch): Promise<AdminUser> =>
    rest.patch<AdminUser>(`/admin/users/${id}`, patch),
  resetPassword: (id: UserId): Promise<{ temporaryPassword: string }> =>
    rest.post<{ temporaryPassword: string }>(`/admin/users/${id}/reset-password`),
  disableUser: (id: UserId): Promise<AdminUser> => rest.post<AdminUser>(`/admin/users/${id}/disable`),
  enableUser: (id: UserId): Promise<AdminUser> => rest.post<AdminUser>(`/admin/users/${id}/enable`),

  listGroups: (q: string, page: number): Promise<AdminPage<AdminGroup>> =>
    rest.get<PaginatedResponse<AdminGroup>>(`/admin/groups${pageQuery(q, page)}`).then(toPage),
  renameGroup: (id: GroupId, name: string): Promise<AdminGroup> =>
    rest.put<AdminGroup>(`/admin/groups/${id}`, { name }),
  setGroupMembers: (id: GroupId, userIds: UserId[]): Promise<AdminGroup> =>
    rest.put<AdminGroup>(`/admin/groups/${id}/members`, { userIds }),
  setGroupOwner: (id: GroupId, userId: UserId): Promise<AdminGroup> =>
    rest.put<AdminGroup>(`/admin/groups/${id}/owner`, { userId }),
  deleteGroup: (id: GroupId): Promise<void> => rest.del(`/admin/groups/${id}`),

  listInvites: (): Promise<AdminInvite[]> => rest.get<{ data: AdminInvite[] }>('/admin/invites').then((r) => r.data),
  createInvites: (input: AdminInviteInput): Promise<AdminInvite[]> =>
    rest.post<{ data: AdminInvite[] }>('/admin/invites', input).then((r) => r.data),
  deleteInvite: (code: string): Promise<void> => rest.del(`/admin/invites/${encodeURIComponent(code)}`),

  // The ingredient analysis (#529, Backend #703): aggregates over all recipes, unpaged.
  ingredientTexts: (): Promise<AdminIngredientText[]> =>
    rest.get<{ data: AdminIngredientText[] }>('/admin/ingredient-texts').then((r) => r.data),
  ingredientUsage: (): Promise<AdminIngredientUsage[]> =>
    rest.get<{ data: AdminIngredientUsage[] }>('/admin/ingredient-usage').then((r) => r.data),
}

// The backend's answer to anyone who isn't admin; the page shows NotFound for it, not an error.
export const isAdminOnly = (e: unknown): boolean => e instanceof ApiError && e.status === 403 && e.code === 'ADMIN_ONLY'
