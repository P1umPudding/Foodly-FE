// One view's data of the ingredient analysis together with the catalog it is joined with. A 403 ADMIN_ONLY goes to
// the page (NotFound); the catalog's own failure is retried through the catalog.
import { useMemo } from 'react'
import { foodly } from '../../../api'
import type { Ingredient } from '../../../api/protocol'
import { useIngredients } from '../../../catalog/CatalogProvider'
import { useRequest } from '../../../hooks/useRequest'
import { useReportAdminOnly } from '../adminOnly'

type Source = 'texts' | 'usage'
type DataOf<S extends Source> = S extends 'texts'
  ? Awaited<ReturnType<typeof foodly.admin.ingredientTexts>>
  : Awaited<ReturnType<typeof foodly.admin.ingredientUsage>>

export function useAnalysisData<S extends Source>(source: S) {
  const onAdminOnly = useReportAdminOnly()
  const request = useRequest<DataOf<S>>(
    () =>
      (
        (source === 'texts' ? foodly.admin.ingredientTexts() : foodly.admin.ingredientUsage()) as Promise<DataOf<S>>
      ).catch((e: unknown) => {
        onAdminOnly(e)
        throw e
      }),
    [source],
  )
  const ingredients = useIngredients()
  const catalog = useMemo<Ingredient[]>(() => Object.values(ingredients.byId), [ingredients.byId])

  if (request.status === 'error') return { status: 'error' as const, error: request.error, retry: request.reload }
  if (ingredients.status === 'error') return { status: 'error' as const, error: null, retry: ingredients.retry }
  if (request.status === 'loading' || ingredients.status === 'loading' || request.data === null)
    return { status: 'loading' as const }
  return { status: 'ready' as const, data: request.data, catalog }
}
