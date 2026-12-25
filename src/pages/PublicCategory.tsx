// A category behind a public link (#881): `/c/:token` lists its recipes, `/c/:token/recipes/:id` shows one of them. For
// anyone who has the link, like `/r/:token`: no session, no catalogs, no shell.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type MutableRefObject } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { Button } from '@postxl/ui-components'
import { ArrowLeft, BookOpen, Search } from 'lucide-react'
import { ApiError, foodly } from '../api'
import type { PublicCategory as PublicCategoryData, PublicRecipe, RecipeId } from '../api/protocol'
import { parseNumericId } from '../components/shell/nav'
import { StaticCatalogProvider } from '../catalog/CatalogProvider'
import { CategoryMark } from '../components/category/CategoryMark'
import { TileGrid } from '../components/list/RecipeListView'
import { SearchInput } from '../components/list/SearchInput'
import { PageTitle } from '../components/PageTitle'
import { PublicCategorySkeleton } from '../components/public/PublicCategorySkeleton'
import { PublicFrame, PublicLoadError } from '../components/public/PublicFrame'
import { PublicRecipeContent } from '../components/public/PublicRecipeContent'
import { tagsOf } from '../components/public/publicTags'
import { RecipeSkeleton } from '../components/recipe/RecipeParts'
import { TileCard } from '../components/recipe/RecipeTile'
import { EmptyState } from '../components/StateCard'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useNoIndex } from '../hooks/useNoIndex'
import { useRequest } from '../hooks/useRequest'
import { categoryColorVars } from '../lib/categoryColor'
import { toError } from '../lib/toError'
import { matchesName } from '../list/search'

// Where the reader left the list. In sessionStorage like the recipe list's: the way through the sign-in unmounts the page.
const PLACE_KEY = 'publicCategory:place'
type Place = { token: string; query: string; y: number }

function savedPlace(token: string): Place {
  try {
    const saved = JSON.parse(sessionStorage.getItem(PLACE_KEY) ?? 'null') as Place | null
    if (saved?.token === token) return saved
  } catch {
    // unreadable entry → start at the top
  }
  return { token, query: '', y: 0 }
}

// Router state of a recipe opened from the list: Back leads there. After the sign-in it is gone, and so is that order.
const FROM_LIST = { fromList: true }
const isFromList = (state: unknown) => (state as typeof FROM_LIST | null)?.fromList === true

const endsLink = (error: Error | null) => error instanceof ApiError && (error.status === 404 || error.status === 410)

const categoryPath = (token: string) => `/c/${encodeURIComponent(token)}`

export function PublicCategory() {
  const { token = '', id } = useParams()
  useNoIndex()
  // Someone who opens a recipe directly needs the list only on the way back.
  const [listOpened, setListOpened] = useState(id === undefined)
  if (id === undefined && !listOpened) setListOpened(true)
  // A newer answer than the list's own, read when a recipe turned out to be missing.
  const [newer, setNewer] = useState<PublicCategoryData | null>(null)
  const list = useRequest(
    () => (listOpened && !newer ? foodly.publicCategory(token) : Promise.resolve(null)),
    [token, listOpened],
  )
  const category = newer ?? list.data
  // The link ended while a recipe was open: the list is no longer to be seen either.
  const [ended, setEnded] = useState<Error | null>(null)
  const place = useRef<Place | null>(null)
  place.current ??= savedPlace(token)

  if (id !== undefined)
    return (
      <RecipePage
        key={id}
        token={token}
        id={parseNumericId(id)}
        category={category}
        onCategory={setNewer}
        onEnded={setEnded}
      />
    )
  return (
    <PublicFrame author={ended ? undefined : category?.owner.displayName} focusExit={false}>
      {category && !ended ? (
        <RecipeTiles category={category} token={token} place={place as MutableRefObject<Place>} />
      ) : ended || list.status === 'error' ? (
        <PublicLoadError noun="Kategorie" error={ended ?? list.error} onRetry={list.reload} />
      ) : (
        <>
          <h1 className="sr-only">Kategorie</h1>
          <PublicCategorySkeleton />
        </>
      )}
    </PublicFrame>
  )
}

function RecipeTiles({
  category,
  token,
  place,
}: {
  category: PublicCategoryData
  token: string
  place: MutableRefObject<Place>
}) {
  useDocumentTitle(`${category.name} · Foodly`)
  const { recipes } = category
  const [query, setQuery] = useState(place.current.query)
  const remember = (change: Partial<Place>) => {
    place.current = { ...place.current, ...change }
    sessionStorage.setItem(PLACE_KEY, JSON.stringify(place.current))
  }
  const onQuery = (next: string) => {
    setQuery(next)
    remember({ query: next })
  }
  const tags = useMemo(() => tagsOf(recipes), [recipes])
  const visible = recipes.filter((r) => matchesName(r.name, query))

  // Before the listener, so the recipe page's position never counts as this list's.
  useLayoutEffect(() => {
    window.scrollTo({ top: place.current.y, left: 0, behavior: 'instant' })
    const onScroll = () => remember({ y: window.scrollY })
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening; `remember` only touches the ref
  }, [])

  return (
    <StaticCatalogProvider tags={tags}>
      <div {...categoryColorVars(category)} className="flex items-center gap-4 rounded-lg bg-cat-soft p-5 phone:p-4">
        <CategoryMark
          category={category}
          size="xl"
          className="size-14 rounded-lg bg-card text-[24px]/none font-bold phone:size-12"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <PageTitle className="text-cat-ink">{category.name}</PageTitle>
          <p className="text-sm text-cat-ink tabular-nums dark:opacity-75">
            {recipes.length} {recipes.length === 1 ? 'Rezept' : 'Rezepte'}
          </p>
        </div>
      </div>

      {recipes.length === 0 ? (
        <EmptyState icon={BookOpen} title="In dieser Kategorie ist noch nichts öffentlich." className="mt-6" />
      ) : (
        <>
          <SearchInput
            value={query}
            onChange={onQuery}
            placeholder="Rezept suchen"
            label={`In „${category.name}“ suchen`}
            clearLabel="Suche leeren"
            className="pt-6 pb-5"
            inputClassName="h-[38px]"
          />
          {visible.length === 0 ? (
            <EmptyState
              icon={Search}
              title={`Nichts gefunden für „${query.trim()}“`}
              description="Prüf die Schreibweise oder such nach etwas anderem."
              action={
                <Button variant="outline" size="sm" onClick={() => onQuery('')}>
                  Suche leeren
                </Button>
              }
            />
          ) : (
            <TileGrid dense>
              {visible.map((r) => (
                <TileCard key={r.id} to={`${categoryPath(token)}/recipes/${r.id}`} state={FROM_LIST} recipe={r} />
              ))}
            </TileGrid>
          )}
        </>
      )}
    </StaticCatalogProvider>
  )
}

// The link works but no longer shows this recipe.
class RecipeMissing extends Error {}

function RecipePage({
  token,
  id,
  category,
  onCategory,
  onEnded,
}: {
  token: string
  id: RecipeId | null
  category: PublicCategoryData | null
  onCategory: (category: PublicCategoryData) => void
  onEnded: (error: Error) => void
}) {
  // The server answers 404 for an unknown link and for a recipe the link doesn't show; the category tells them apart.
  const reasonOf = async (error: unknown): Promise<Error> => {
    let reason = toError(error)
    if (error instanceof ApiError && error.status === 404) {
      try {
        onCategory(await foodly.publicCategory(token))
        return new RecipeMissing()
      } catch (e) {
        reason = toError(e)
      }
    }
    if (endsLink(reason)) onEnded(reason)
    return reason
  }
  const load = async (): Promise<PublicRecipe> => {
    try {
      // A mistyped address: no recipe either way.
      if (id === null) throw new ApiError('no recipe id', 404)
      return await foodly.publicCategoryRecipe(token, id)
    } catch (e) {
      throw await reasonOf(e)
    }
  }
  const { status, data: recipe, error: loadError, reload } = useRequest(load, [token, id])
  // Taking the recipe over can find that it is gone since.
  const [goneSince, setGoneSince] = useState<Error | null>(null)
  const error = goneSince ?? loadError
  const missing = error instanceof RecipeMissing
  const linkGone = endsLink(error)
  const onLinkGone = async (e: ApiError) => {
    const reason = await reasonOf(e)
    if (!(reason instanceof RecipeMissing) && !endsLink(reason)) throw reason
    setGoneSince(reason)
  }
  const navigate = useNavigate()
  const fromList = isFromList(useLocation().state)
  // Back like the browser where it leads to the list, so no entry piles up.
  const onBack = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!fromList || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    void navigate(-1)
  }
  const backRef = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    // The button that led here is gone.
    if (goneSince) backRef.current?.focus()
  }, [goneSince])
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [])

  return (
    <PublicFrame author={error ? undefined : recipe?.author.displayName} focusExit={goneSince !== null && linkGone}>
      {!linkGone && (
        <Button asChild variant="ghost" size="sm" className="mb-4 -ml-3 max-w-full touch:h-10">
          <Link ref={backRef} to={categoryPath(token)} onClick={onBack}>
            <ArrowLeft aria-hidden className="size-4" />
            <span className="truncate">{category ? `Zurück zu „${category.name}“` : 'Zurück zur Kategorie'}</span>
          </Link>
        </Button>
      )}
      {status === 'loading' && (
        <>
          <h1 className="sr-only">Rezept</h1>
          <RecipeSkeleton />
        </>
      )}
      {missing && (
        <>
          <h1 className="sr-only">Rezept</h1>
          <EmptyState role="alert" icon={BookOpen} title="Dieses Rezept ist nicht mehr in der Kategorie." />
        </>
      )}
      {error && !missing && <PublicLoadError noun="Rezept" error={error} onRetry={reload} />}
      {recipe && id !== null && !error && (
        <PublicRecipeContent recipe={recipe} source={{ categoryToken: token, recipeId: id }} onLinkGone={onLinkGone} />
      )}
    </PublicFrame>
  )
}
