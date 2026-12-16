// REST-mode stub of the planer until Backend #658 serves /meal-plan (ADR 0003, StubFeature 'mealPlan'). Entries live in
// localStorage per user, group plans included, so they are only in this browser. The stub doesn't know recipe_access:
// no rule-4 check, `copy` never skips. A recipe entry keeps the recipe's name and main image from the time it was
// planned (read once from GET /recipes/:id).

import { isRecord, stubStore, stubUserId } from './stubs'
import { rest } from './rest'
import { copiedItems, entryNotFound, inRange, newItem, patchedItem } from './mealPlan'
import type {
  MealPlanCopyInput,
  MealPlanCopyResult,
  MealPlanEntry,
  MealPlanEntryId,
  MealPlanEntryInput,
  MealPlanEntryPatch,
  MealPlanRange,
  Recipe,
  UserId,
} from './protocol'

// { [userId]: { nextId, entries } }
const KEY = 'mealPlan'
type Plan = { nextId: number; entries: MealPlanEntry[] }

function signedInUser(): UserId {
  const user = stubUserId()
  if (user === null) throw new Error('Nicht angemeldet')
  return user
}

function isEntry(value: unknown): value is MealPlanEntry {
  return (
    isRecord(value) &&
    typeof value.id === 'number' &&
    typeof value.date === 'string' &&
    typeof value.meal === 'string' &&
    typeof value.position === 'number'
  )
}

function readPlan(user: UserId): Plan {
  const stored = stubStore.read<Record<string, unknown>>(KEY, {})[user]
  if (!isRecord(stored) || !Array.isArray(stored.entries)) return { nextId: 1, entries: [] }
  const entries = stored.entries.filter(isEntry)
  const nextId = typeof stored.nextId === 'number' ? stored.nextId : 1
  return { nextId: Math.max(nextId, ...entries.map((e) => e.id + 1)), entries }
}

function writePlan(user: UserId, plan: Plan): void {
  stubStore.write(KEY, { ...stubStore.read<Record<string, unknown>>(KEY, {}), [user]: plan })
}

function find(plan: Plan, id: MealPlanEntryId): MealPlanEntry {
  const entry = plan.entries.find((e) => e.id === id)
  if (!entry) throw entryNotFound()
  return entry
}

export const mealPlanStub = {
  list: async (range: MealPlanRange): Promise<MealPlanEntry[]> => inRange(readPlan(signedInUser()).entries, range),

  create: async (input: MealPlanEntryInput): Promise<MealPlanEntry> => {
    const user = signedInUser()
    newItem(readPlan(user).entries, 0, input) // a 422 before the recipe request
    const recipe =
      input.recipeId === undefined
        ? null
        : await rest
            .get<Recipe>(`/recipes/${input.recipeId}`)
            .then((r) => ({ id: r.id, name: r.name, mainImage: r.mainImage }))
    // Read again after the await: another write may have landed meanwhile.
    const plan = readPlan(user)
    const placed = newItem(plan.entries, plan.nextId, input)
    const entry: MealPlanEntry = { ...placed, createdBy: user, recipe }
    writePlan(user, { nextId: plan.nextId + 1, entries: [...plan.entries, entry] })
    return entry
  },

  update: async (id: MealPlanEntryId, patch: MealPlanEntryPatch): Promise<MealPlanEntry> => {
    const user = signedInUser()
    const plan = readPlan(user)
    const updated = patchedItem(plan.entries, find(plan, id), patch)
    writePlan(user, { ...plan, entries: plan.entries.map((e) => (e.id === id ? updated : e)) })
    return updated
  },

  remove: async (id: MealPlanEntryId): Promise<void> => {
    const user = signedInUser()
    const plan = readPlan(user)
    find(plan, id)
    writePlan(user, { ...plan, entries: plan.entries.filter((e) => e.id !== id) })
  },

  copy: async (input: MealPlanCopyInput): Promise<MealPlanCopyResult> => {
    const user = signedInUser()
    const plan = readPlan(user)
    let nextId = plan.nextId
    const { copies } = copiedItems(plan.entries, input, () => nextId++)
    const data = copies.map((e) => ({ ...e, createdBy: user }))
    writePlan(user, { nextId, entries: [...plan.entries, ...data] })
    return { data, skipped: 0 }
  },
}
