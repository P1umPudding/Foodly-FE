// A recipe behind a public link, `/r/:token` (#516): for anyone who has the link, signed in or not. No session, no
// catalogs, no shell; only the recipe's content.
import { useState } from 'react'
import { useParams } from 'react-router'
import { foodly, type ApiError } from '../api'
import { PublicFrame, PublicLoadError } from '../components/public/PublicFrame'
import { PublicRecipeContent } from '../components/public/PublicRecipeContent'
import { RecipeSkeleton } from '../components/recipe/RecipeParts'
import { useNoIndex } from '../hooks/useNoIndex'
import { useRequest } from '../hooks/useRequest'

export function PublicRecipe() {
  const { token = '' } = useParams()
  const { status, data: recipe, error, reload } = useRequest(() => foodly.publicRecipe(token), [token])
  useNoIndex()
  // Taking the recipe over can find that the link has ended since.
  const [gone, setGone] = useState<ApiError | null>(null)

  return (
    <PublicFrame author={gone ? undefined : recipe?.author.displayName} focusExit={gone !== null}>
      {status === 'loading' && (
        <>
          <h1 className="sr-only">Rezept</h1>
          <RecipeSkeleton />
        </>
      )}
      {(status === 'error' || gone) && <PublicLoadError noun="Rezept" error={gone ?? error} onRetry={reload} />}
      {recipe && !gone && <PublicRecipeContent recipe={recipe} source={{ recipeToken: token }} onLinkGone={setGone} />}
    </PublicFrame>
  )
}
