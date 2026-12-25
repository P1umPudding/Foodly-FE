// A recipe behind a public link, `/r/:token` (#516): for anyone who has the link, signed in or not. No session, no
// catalogs, no shell; only the recipe's content, built from the detail page's parts.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { buttonVariants, cn } from '@postxl/ui-components'
import { Link2Off } from 'lucide-react'
import { ApiError, foodly } from '../api'
import { parseTagId } from '../api/tags'
import type { PublicRecipe as PublicRecipeData, Tag } from '../api/protocol'
import { StaticCatalogProvider } from '../catalog/CatalogProvider'
import { parseSize, withSize } from '../cook/size'
import { Lightbox } from '../components/recipe/Lightbox'
import { NutritionSection } from '../components/recipe/NutritionSection'
import { PortionScaler } from '../components/recipe/PortionScaler'
import { RecipeHero, RecipeImages } from '../components/recipe/RecipeImages'
import {
  HEAD_GRID,
  HERO_WIDTH,
  RecipeNotes,
  RecipeSkeleton,
  RecipeSource,
  RecipeTime,
  RecipeTitle,
} from '../components/recipe/RecipeParts'
import { SectionBlock } from '../components/recipe/SectionBlock'
import { TagChips } from '../components/recipe/TagChips'
import { TakeOverRecipe } from '../components/recipe/TakeOverRecipe'
import { Brand } from '../components/shell/BrandMark'
import { Page } from '../components/shell/Page'
import { EmptyState, ErrorState } from '../components/StateCard'
import { useAuthSession } from '../hooks/useAuthSession'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useNoIndex } from '../hooks/useNoIndex'
import { useRequest } from '../hooks/useRequest'
import { userErrorText } from '../lib/errorMessage'
import { plainTagText, TAG_TOKEN } from '../lib/tagTokens'

export const LINK_UNKNOWN = 'Diesen Link gibt es nicht.'
export const LINK_GONE = 'Dieser Link ist abgelaufen oder wurde zurückgezogen.'

// The tag catalog needs a session. Every tag the recipe names counts as known instead, so a token reads as its name
// (`{Portionen}` → „Portionen“) and not as literal braces.
function tagsOf(recipe: PublicRecipeData): Tag[] {
  const ids = new Set(recipe.tags)
  const collect = (value: unknown) => {
    if (typeof value === 'string') for (const [, , id] of value.matchAll(TAG_TOKEN)) ids.add(id)
    else if (value !== null && typeof value === 'object') Object.values(value).forEach(collect)
  }
  collect(recipe)
  // The operator's own icons (`svg:<hash>`) come from a route that needs a session, so those tags keep their name only.
  return [...ids].map((id) => ({ id, svg: null, ...(parseTagId(id).icon?.startsWith('svg:') && { icon: null }) }))
}

export function PublicRecipe() {
  const { token = '' } = useParams()
  const { status, data: recipe, error, reload } = useRequest(() => foodly.publicRecipe(token), [token])
  useNoIndex()
  // Taking the recipe over can find that the link has ended since.
  const [gone, setGone] = useState<ApiError | null>(null)

  return (
    <Frame author={gone ? undefined : recipe?.author.displayName} focusExit={gone !== null}>
      {status === 'loading' && (
        <>
          <h1 className="sr-only">Rezept</h1>
          <RecipeSkeleton />
        </>
      )}
      {(status === 'error' || gone) && <LoadError error={gone ?? error} onRetry={reload} />}
      {recipe && !gone && <Content recipe={recipe} token={token} onLinkGone={setGone} />}
    </Frame>
  )
}

// `focusExit`: the button that led here is gone, so the way out takes the focus.
function Frame({ author, focusExit, children }: { author?: string; focusExit: boolean; children: ReactNode }) {
  const signedIn = useAuthSession() !== null
  const exitRef = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    if (focusExit) exitRef.current?.focus()
  }, [focusExit])
  return (
    <main className="min-h-dvh bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[calc(2.5rem+env(safe-area-inset-bottom))] pl-[env(safe-area-inset-left)] text-foreground">
      <Page>
        <div className="mb-6 flex items-center gap-3 border-b pb-3">
          <Brand small />
          {author && (
            <p className="min-w-0 flex-1 text-sm wrap-anywhere text-muted-foreground">
              Mit Foodly geteilt von {author}
            </p>
          )}
          <Link
            ref={exitRef}
            to={signedIn ? '/' : '/login'}
            className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'ml-auto shrink-0 touch:h-10')}
          >
            {signedIn ? 'Zur Startseite' : 'Anmelden'}
          </Link>
        </div>
        {children}
      </Page>
    </main>
  )
}

function LoadError({ error, onRetry }: { error: Error | null; onRetry: () => void }) {
  const status = error instanceof ApiError ? error.status : null
  return (
    <>
      <h1 className="sr-only">Rezept</h1>
      {status === 404 || status === 410 ? (
        <EmptyState role="alert" icon={Link2Off} title={status === 404 ? LINK_UNKNOWN : LINK_GONE} />
      ) : (
        <ErrorState
          title="Rezept konnte nicht geladen werden"
          description={status === null ? userErrorText(error) : 'Bitte versuch es gleich noch einmal.'}
          onRetry={onRetry}
        />
      )}
    </>
  )
}

function Content({
  recipe,
  token,
  onLinkGone,
}: {
  recipe: PublicRecipeData
  token: string
  onLinkGone: (error: ApiError) => void
}) {
  const tags = useMemo(() => tagsOf(recipe), [recipe])
  const plainName = plainTagText(recipe.name, Object.fromEntries(tags.map((t) => [t.id, t])))
  useDocumentTitle(`${plainName} · Foodly`)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const factor = parseSize(searchParams, recipe.sizeNumber)
  // replace: stepping the size must not pile up history entries.
  const setFactor = (next: number) => setSearchParams((p) => withSize(p, next, recipe.sizeNumber), { replace: true })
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
              <TakeOverRecipe token={token} onLinkGone={onLinkGone} />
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
