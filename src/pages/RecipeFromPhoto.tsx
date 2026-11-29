// „Rezept aus Foto“ (#359): choose or take a photo, let the backend read it (a placeholder until Backend #28, see
// foodly.recognizeRecipe), check the recognised fields next to the photo, then hand them to the editor as an unsaved
// draft. In REST mode the stub recognises nothing, so the fields are a plain form for typing the recipe in by hand.
import { useEffect, useState, type ChangeEvent } from 'react'
import { useNavigate } from 'react-router'
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  Input,
  Label,
  Spinner,
  Textarea,
} from '@postxl/ui-components'
import { Camera, ImagePlus } from 'lucide-react'
import { foodly } from '../api'
import { useIngredients } from '../catalog/CatalogProvider'
import { DemoHint } from '../components/DemoHint'
import { SAFE_BOTTOM } from '../components/editor/layout'
import { Page } from '../components/shell/Page'
import { draftFromFields, type RecognizedFields } from '../editor/recognized'
import { errorMessage } from '../lib/errorMessage'
import { isNative } from '../native/platform'

type Phase = 'pick' | 'recognizing' | 'review' | 'error'

const EMPTY: RecognizedFields = { name: '', ingredients: '', steps: '' }

export function RecipeFromPhoto() {
  const navigate = useNavigate()
  const { byId } = useIngredients()
  const [phase, setPhase] = useState<Phase>('pick')
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [fields, setFields] = useState<RecognizedFields>(EMPTY)
  const [error, setError] = useState<string | null>(null)
  const preview = usePreviewUrl(photo)

  const recognize = async (image: Blob) => {
    setPhoto(image)
    setPhase('recognizing')
    setError(null)
    try {
      const result = await foodly.recognizeRecipe(image)
      setFields({ name: result.name, ingredients: result.ingredients.join('\n'), steps: result.steps.join('\n') })
      setPhase('review')
    } catch (e) {
      setError(errorMessage(e, 'unbekannter Fehler'))
      setPhase('error')
    }
  }

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    // Cleared, so choosing the same file again still fires a change.
    e.target.value = ''
    if (file) void recognize(file)
  }

  const onCamera = async () => {
    try {
      const { takeRecipePhoto } = await import('../native/camera')
      const image = await takeRecipePhoto()
      if (image) void recognize(image)
    } catch (e) {
      setError(errorMessage(e, 'Kamera nicht verfügbar'))
      setPhase('error')
    }
  }

  // replace: Back from the editor leads to the empty new recipe, not to this page reset to its start.
  const accept = () =>
    void navigate('/recipes/new', { replace: true, state: { draft: draftFromFields(fields, Object.values(byId)) } })

  const patch = (p: Partial<RecognizedFields>) => setFields((f) => ({ ...f, ...p }))

  return (
    <Page className={`pb-10 ${SAFE_BOTTOM}`}>
      <h1 className="sr-only">Rezept aus Foto</h1>
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-8 phone:flex phone:flex-col phone:gap-5">
        <Card className="gap-3 p-4">
          {preview ? (
            <img src={preview} alt="Rezeptfoto" className="max-h-[70vh] w-full rounded-md object-contain" />
          ) : (
            <p className="text-sm text-muted-foreground">
              Fotografiere ein Rezept aus einem Kochbuch oder von einem Zettel. Die erkannten Felder kannst du vor dem
              Übernehmen prüfen.
            </p>
          )}
          <PhotoSource
            hasPhoto={photo !== null}
            disabled={phase === 'recognizing'}
            onFile={onFile}
            onCamera={() => void onCamera()}
          />
        </Card>

        <div className="flex flex-col gap-4">
          {phase === 'pick' && (
            <Button variant="ghost" size="sm" className="self-start" onClick={() => setPhase('review')}>
              Ohne Foto selbst ausfüllen
            </Button>
          )}
          {phase === 'recognizing' && (
            <p role="status" className="flex items-center gap-2 text-muted-foreground">
              <Spinner className="size-4" />
              Text wird erkannt …
            </p>
          )}
          {phase === 'error' && (
            <Alert variant="destructive">
              <AlertTitle>Text konnte nicht erkannt werden</AlertTitle>
              <AlertDescription className="flex flex-col items-start gap-2">
                <span>{error}</span>
                <span className="flex flex-wrap gap-2">
                  {photo && (
                    <Button variant="outline" size="sm" onClick={() => void recognize(photo)}>
                      Erneut versuchen
                    </Button>
                  )}
                  <Button variant="outline" size="sm" onClick={() => setPhase('review')}>
                    Selbst ausfüllen
                  </Button>
                </span>
              </AlertDescription>
            </Alert>
          )}
          {phase === 'review' && (
            <Card className="gap-4 p-4">
              <DemoHint feature="recognizeRecipe" />
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="photo-name">Titel</Label>
                <Input id="photo-name" value={fields.name} onChange={(e) => patch({ name: e.target.value })} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="photo-ingredients">Zutaten (eine pro Zeile)</Label>
                <Textarea
                  id="photo-ingredients"
                  rows={8}
                  value={fields.ingredients}
                  onChange={(e) => patch({ ingredients: e.target.value })}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="photo-steps">Schritte (einer pro Zeile)</Label>
                <Textarea
                  id="photo-steps"
                  rows={8}
                  value={fields.steps}
                  onChange={(e) => patch({ steps: e.target.value })}
                />
              </div>
              <Button className="self-end" onClick={accept}>
                Übernehmen
              </Button>
            </Card>
          )}
        </div>
      </div>
    </Page>
  )
}

function PhotoSource({
  hasPhoto,
  disabled,
  onFile,
  onCamera,
}: {
  hasPhoto: boolean
  disabled: boolean
  onFile: (e: ChangeEvent<HTMLInputElement>) => void
  onCamera: () => void
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {isNative() && (
        <Button variant="outline" size="sm" disabled={disabled} onClick={onCamera}>
          <Camera aria-hidden />
          Foto aufnehmen
        </Button>
      )}
      {/* No `capture`: phones would then open only the camera; without it they offer camera and gallery. */}
      {/* eslint-disable-next-line react/forbid-elements -- native file picker, @postxl/ui-components has no file input */}
      <input
        id="recipe-photo"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        disabled={disabled}
        onChange={onFile}
      />
      <Button asChild variant={isNative() ? 'ghost' : 'outline'} size="sm" aria-disabled={disabled || undefined}>
        <label htmlFor="recipe-photo">
          <ImagePlus aria-hidden />
          {hasPhoto ? 'Anderes Foto' : 'Foto auswählen'}
        </label>
      </Button>
    </div>
  )
}

// Created and revoked per photo in one effect, so StrictMode's second run gets a URL of its own.
function usePreviewUrl(photo: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!photo) return
    const next = URL.createObjectURL(photo)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [photo])
  return photo ? url : null
}
