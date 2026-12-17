// „Verwaltung“ (#603): people, groups, invite codes and the ingredient analysis (#529) for the admins (`me.isAdmin`,
// Backend #602). Everyone else gets NotFound, also when the backend answers 403 ADMIN_ONLY (the role moved since `me`
// was loaded). The tab is in the URL (`?tab=groups`); people is the default and leaves the parameter out. A tab's own
// parameters (the ingredients' `view`, `sort`, `dir`, `cat`) go when the tab changes.
import { lazy, Suspense, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@postxl/ui-components'
import { isAdminOnly } from '../api/admin'
import { useMe } from '../catalog/CatalogProvider'
import { AdminGroups } from '../components/admin/AdminGroups'
import { AdminInvites } from '../components/admin/AdminInvites'
import { AdminUsers } from '../components/admin/AdminUsers'
import { AdminOnlyContext } from '../components/admin/adminOnly'
import { GroupRowsSkeleton } from '../components/group/GroupRows'
import { Page } from '../components/shell/Page'
import { NotFound } from './NotFound'

const IngredientsTab = lazy(() =>
  import('../components/admin/ingredients/IngredientsTab').then((m) => ({ default: m.IngredientsTab })),
)
// The ingredients tab's own parameters (`VIEW_PARAMS` in IngredientsTab, not imported: that module loads lazily).
export const TAB_PARAMS = ['view', 'sort', 'dir', 'cat']

const TABS = [
  { value: 'users', label: 'Personen' },
  { value: 'groups', label: 'Gruppen' },
  { value: 'invites', label: 'Einladungen' },
  { value: 'ingredients', label: 'Zutaten' },
] as const
type Tab = (typeof TABS)[number]['value']

const isTab = (value: string | null): value is Tab => TABS.some((t) => t.value === value)

export function Admin() {
  const me = useMe()
  const [params, setParams] = useSearchParams()
  const requested = params.get('tab')
  const tab: Tab = isTab(requested) ? requested : 'users'
  const [denied, setDenied] = useState(false)
  const onAdminOnly = (e: unknown) => {
    if (isAdminOnly(e)) setDenied(true)
  }

  if (denied || (me !== null && !me.isAdmin)) return <NotFound />

  return (
    <AdminOnlyContext.Provider value={onAdminOnly}>
      <Page className="pb-10 phone:pb-24">
        <h1 className="sr-only">Verwaltung</h1>
        <div className="max-w-[720px]">
          {me === null ? (
            <GroupRowsSkeleton rows={4} testId="admin-skeleton" />
          ) : (
            <Tabs
              value={tab}
              onValueChange={(value) =>
                setParams(
                  (prev) => {
                    const next = new URLSearchParams(prev)
                    TAB_PARAMS.forEach((p) => next.delete(p))
                    if (value === 'users') next.delete('tab')
                    else next.set('tab', value)
                    return next
                  },
                  { replace: true },
                )
              }
            >
              <TabsList className="mb-4 w-full touch:h-10">
                {TABS.map((t) => (
                  <TabsTrigger key={t.value} value={t.value} variant="default">
                    {t.label}
                  </TabsTrigger>
                ))}
              </TabsList>
              <TabsContent value="users">
                <AdminUsers />
              </TabsContent>
              <TabsContent value="groups">
                <AdminGroups />
              </TabsContent>
              <TabsContent value="invites">
                <AdminInvites />
              </TabsContent>
              <TabsContent value="ingredients">
                <Suspense fallback={<GroupRowsSkeleton rows={4} testId="admin-list-skeleton" />}>
                  <IngredientsTab />
                </Suspense>
              </TabsContent>
            </Tabs>
          )}
        </div>
      </Page>
    </AdminOnlyContext.Provider>
  )
}
