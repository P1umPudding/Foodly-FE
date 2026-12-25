// A recipe behind a public link, of its own (`/r/:token`) or of a category (`/c/:token/recipes/:id`), built from the
// detail page's parts.
import { useMemo, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import type { ApiError } from '../../api'
import type { PublicRecipe, PublicRecipeSource } from '../../api/protocol'
import { StaticCatalogProvider } from '../../catalog/CatalogProvider'
import { parseSize, withSize } from '../../cook/size'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { plainTagText } from '../../lib/tagTokens'
import { Lightbox } from '../recipe/Lightbox'
import { NutritionSection } from '../recipe/NutritionSection'
import { PortionScaler } from '../recipe/PortionScaler'
import { RecipeHero, RecipeImages } from '../recipe/RecipeImages'
import { HEAD_GRID, HERO_WIDTH, RecipeNotes, RecipeSource, RecipeTime, RecipeTitle } from '../recipe/RecipeParts'
import { SectionBlock } from '../recipe/SectionBlock'
import { TagChips } from '../recipe/TagChips'
import { TakeOverRecipe } from '../recipe/TakeOverRecipe'
import { tagsOf } from './publicTags'

export function PublicRecipeContent({
  recipe,
  source,
  onLinkGone,
}: {
  recipe: PublicRecipe
  source: PublicRecipeSource
  onLinkGone: (error: ApiError) => void | Promise<void>
}) {
  const tags = useMemo(() => tagsOf([recipe]), [recipe])
  const plainName = plainTagText(recipe.name, Object.fromEntries(tags.map((t) => [t.id, t])))
  useDocumentTitle(`${plainName} · Foodly`)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const factor = parseSize(searchParams, recipe.sizeNumber)
  // replace: stepping the size must not pile up history entries.
  // The entry's state says whether the category's list lies behind it, so it stays.
  const { state } = useLocation()
  const setFactor = (next: number) =>
    setSearchParams((p) => withSize(p, next, recipe.sizeNumber), { replace: true, state: state as unknown })
  const images = recipe.mainImage ? [recipe.mainImage, ...recipe.images] : recipe.images
  const hasPhoto = images.length > 0

  return (
    <StaticCatalogProvider tags={tags}>
      <article>
        <header className={hasPhoto ? HEAD_GRID : 'max-w-[720px]'}>
          {hasPhoto && (
            <RecipeHero image={images[0]} alt={plainName} onOpen={() => setLightboxIndex(0)} className={HERO_WIDTH} />
          )}
          <div>
            <RecipeTitle name={recipe.name} hasPhoto={hasPhoto} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
              <RecipeTime recipe={recipe} />
            </div>
            {recipe.tags.length > 0 && (
              <div className="mt-3">
                <TagChips tags={recipe.tags} />
              </div>
            )}
            <RecipeNotes notes={recipe.notes} />
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <PortionScaler
                factor={factor}
                onChange={setFactor}
                sizeNumber={recipe.sizeNumber}
                sizeText={recipe.sizeText}
                sizeNote={recipe.sizeNote}
              />
            </div>
            <div className="mt-5">
              <TakeOverRecipe source={source} onLinkGone={onLinkGone} />
            </div>
          </div>
        </header>

        {recipe.sections.map((section, k) => (
          <SectionBlock
            key={section.id}
            section={section}
            showTitle={recipe.sections.length > 1}
            recipeName={plainName}
            stepOffset={recipe.sections.slice(0, k).reduce((n, s) => n + s.steps.length, 0)}
            factor={factor}
            timers={false}
          />
        ))}

        {/* Only values the recipe brings: computing them needs the ingredient catalog. */}
        {recipe.nutrition && <NutritionSection recipe={recipe} factor={factor} />}

        <RecipeImages images={images} onOpen={setLightboxIndex} />
        <RecipeSource source={recipe.source} />

        {lightboxIndex !== null && (
          <Lightbox
            images={images}
            index={lightboxIndex}
            onIndexChange={setLightboxIndex}
            onClose={() => setLightboxIndex(null)}
          />
        )}
      </article>
    </StaticCatalogProvider>
  )
}
