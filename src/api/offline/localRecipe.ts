// The recipe an offline write answers with: the write body (bare ids) expanded back into the read shape from what
// the device already has — the cached copy for images and line ids, the cached ingredient catalog for names.
import type { CreateRecipe, Ingredient, Recipe, RecipeId, UserId } from '../protocol'

export function toLocalRecipe(
  id: RecipeId,
  input: CreateRecipe,
  base: Recipe | undefined,
  ingredients: Ingredient[],
  me: UserId,
): Recipe {
  const names = new Map(ingredients.map((i) => [i.id, i.name]))
  for (const line of base?.sections.flatMap((s) => s.ingredients) ?? [])
    if (line.ingredient && !names.has(line.ingredient.id)) names.set(line.ingredient.id, line.ingredient.name)
  const images = new Map([...(base?.mainImage ? [base.mainImage] : []), ...(base?.images ?? [])].map((i) => [i.id, i]))
  const now = new Date().toISOString()
  // Absent in the input = unchanged, as on the server.
  const nutrition = input.nutrition !== undefined ? input.nutrition : base?.nutrition
  return {
    id,
    owner: base?.owner ?? me,
    editors: base?.editors ?? [],
    viewers: base?.viewers ?? [],
    editorGroups: base?.editorGroups ?? [],
    viewerGroups: base?.viewerGroups ?? [],
    // An old copy without it stays without it; a recipe created here is the user's own.
    ...(base ? base.myRole && { myRole: base.myRole } : { myRole: 'owner' as const }),
    ...(base?.categoryShare && { categoryShare: base.categoryShare }),
    createdAt: base?.createdAt ?? now,
    // Only a stamp the server handed out: it is the base of the next save (#558). Without a copy there is none.
    updatedAt: base ? base.updatedAt : null,
    myAccessSince: base?.myAccessSince ?? now,
    // No syncVersion: this content is not the server's, so the next sync must load the recipe (#625).
    rating: base?.rating ?? [],
    name: input.name,
    tags: input.tags,
    source: input.source,
    time: input.time,
    workMinutes: input.workMinutes,
    overallMinutes: input.overallMinutes,
    sizeNumber: input.sizeNumber,
    sizeText: input.sizeText,
    sizeNote: input.sizeNote ?? null,
    notes: input.notes,
    ...(nutrition !== undefined && { nutrition }),
    mainImage: input.mainImage === null ? null : (images.get(input.mainImage) ?? null),
    images: input.images.flatMap((imageId) => images.get(imageId) ?? []),
    // Negative line ids for lines the server hasn't seen; the next read replaces them.
    sections: input.sections.map((section, si) => ({
      id: base?.sections[si]?.id ?? -(si + 1),
      name: section.name,
      steps: section.steps,
      ingredients: section.ingredients.map((line, li) => ({
        id: base?.sections[si]?.ingredients[li]?.id ?? -(li + 1),
        ingredient: line.ingredient === null ? null : { id: line.ingredient, name: names.get(line.ingredient) ?? '' },
        text: line.text,
        amount: line.amount,
        amountPrefix: line.amountPrefix,
        unit: line.unit,
        displayName: line.displayName ?? null,
      })),
    })),
  }
}
