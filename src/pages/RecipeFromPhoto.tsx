// „Rezept aus Foto“ (#359): choose or take a photo, let the backend read it (a placeholder until Backend #28, see
// foodly.recognizeRecipe), check the recognised fields next to the photo, then hand them to the editor as an unsaved
// draft. In REST mode the stub recognises nothing, so the fields are a plain form for typing the recipe in by hand.
import { useEffect, useRef, useState, type ChangeEvent, type MouseEvent, type RefObject } from 'react'
import { useLocation, useNavigate } from 'react-router'
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  CardContent,
  Input,
  Label,
  Spinner,
  Textarea,
  toast,
} from '@postxl/ui-components'
import { Camera, ImagePlus } from 'lucide-react'
import { foodly } from '../api'
import { useIngredients } from '../catalog/CatalogProvider'
import { DemoHint } from '../components/DemoHint'
import { SAFE_BOTTOM } from '../components/editor/layout'
import { usePhotoCrop } from '../components/photo/usePhotoCrop'
import { Page } from '../components/shell/Page'
import { TouchSwitch } from '../components/TouchSwitch'
import { importedState } from '../editor/imported'
import { handedPhoto, handOverPhoto, releasePhoto } from '../editor/photoHandoff'
import { readSharedPhoto } from '../editor/sharedPhoto'
import { draftFromFields, type RecognizedFields } from '../editor/recognized'
import { errorMessage } from '../lib/errorMessage'
import { isAndroid, isNative } from '../native/platform'

type Phase = 'pick' | 'recognizing' | 'review' | 'error'

const EMPTY: RecognizedFields = { name: '', ingredients: '', steps: '' }

export function RecipeFromPhoto() {
  const navigate = useNavigate()
  const { byId } = useIngredients()
  const [phase, setPhase] = useState<Phase>('pick')
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [fields, setFields] = useState<RecognizedFields>(EMPTY)
  const [error, setError] = useState<string | null>(null)
  // Off by default: a camera photo is often several MB, and not every recipe wants its cookbook page as the image (#400).
  const [usePhoto, setUsePhoto] = useState(false)
  const preview = usePreviewUrl(photo)
  const { state } = useLocation()

  // Only the latest photo's result counts: a photo shared while another is still being read replaces it (#645).
  const latest = useRef(0)
  const source = useRef<HTMLDivElement>(null)
  // The control the photo came from. After „Übernehmen“ the recognition disables it; then its surroundings take the focus.
  const trigger = useRef<HTMLInputElement | HTMLButtonElement | null>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const {
    crop,
    cancel: cancelCrop,
    opening,
    dialog: cropDialog,
  } = usePhotoCrop(() => {
    const from = trigger.current
    if (from?.isConnected && !from.disabled) from.focus()
    else source.current?.focus()
  })
  const recognize = async (image: Blob) => {
    const run = ++latest.current
    setPhoto(image)
    setPhase('recognizing')
    setError(null)
    try {
      const result = await foodly.recognizeRecipe(image)
      if (run !== latest.current) return
      // What the user already typed wins: a new photo (or the REST stub's empty result) must not wipe it.
      setFields((f) => ({
        name: f.name || result.name,
        ingredients: f.ingredients || result.ingredients.join('\n'),
        steps: f.steps || result.steps.join('\n'),
      }))
      setPhase('review')
    } catch (e) {
      if (run !== latest.current) return
      setError(errorMessage(e, 'unbekannter Fehler'))
      setPhase('error')
    }
  }

  // Cut first (#867), then recognised; „Foto als Rezeptbild verwenden“ takes the same cut.
  const cropAndRecognize = async (image: Blob) => {
    const cut = await crop(image)
    if (cut) await recognize(cut)
  }

  // A photo shared to Foodly (#645) starts the recognition by itself. Per id, not per mount: a second share while this
  // page is open arrives as new state on the same page. Once per id (StrictMode runs effects twice).
  const sharedId = readSharedPhoto(state)
  const takenShare = useRef<string | null>(null)
  useEffect(() => {
    if (sharedId === null || takenShare.current === sharedId) return
    takenShare.current = sharedId
    const shared = handedPhoto(sharedId)
    releasePhoto(sharedId)
    if (shared === null) return
    // It replaces a photo still waiting to be cut.
    cancelCrop()
    // A new shared photo is a new recipe: the fields of the previous one would otherwise win over its result.
    setFields(EMPTY)
    void recognize(shared)
  }, [sharedId, cancelCrop])

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    // Cleared, so choosing the same file again still fires a change.
    e.target.value = ''
    // The camera's input (#962) is hidden: its button is the trigger.
    if (!e.target.hasAttribute('capture')) trigger.current = e.target
    if (file) void cropAndRecognize(file)
  }

  const onCamera = async (e: MouseEvent<HTMLButtonElement>) => {
    trigger.current = e.currentTarget
    if (!isNative()) {
      cameraInput.current?.click()
      return
    }
    try {
      const { takeRecipePhoto } = await import('../native/camera')
      const image = await takeRecipePhoto()
      if (image) void cropAndRecognize(image)
    } catch (error) {
      // A camera problem is no recognition error: the page stays as it is, the camera can simply be tried again.
      toast.error(`Kamera nicht verfügbar: ${errorMessage(error, 'unbekannter Fehler')}`)
    }
  }

  // replace: Back from the editor leads to the empty new recipe, not to this page reset to its start.
  const accept = () =>
    void navigate('/recipes/new', {
      replace: true,
      state: importedState({
        draft: draftFromFields(fields, Object.values(byId)),
        info: { kind: 'photo' },
        ...(usePhoto && photo !== null ? { photoId: handOverPhoto(photo) } : {}),
      }),
    })

  const patch = (p: Partial<RecognizedFields>) => setFields((f) => ({ ...f, ...p }))

  return (
    <Page className={`pb-10 ${SAFE_BOTTOM}`}>
      <h1 className="sr-only">Rezept aus Foto</h1>
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-8 phone:flex phone:flex-col phone:items-stretch phone:gap-5">
        {/* postxl's Card is a plain block (no flex): its gap and self-* go on CardContent, as in the editor (#522). */}
        <Card className="py-0">
          <CardContent className="p-4 phone:p-3.5">
            <div ref={source} tabIndex={-1} className="flex flex-col gap-3 outline-none">
              {preview ? (
                <img src={preview} alt="Rezeptfoto" className="max-h-[70vh] w-full rounded-md object-contain" />
              ) : (
                <p className="text-sm text-muted-foreground">
                  Fotografiere ein Rezept aus einem Kochbuch oder von einem Zettel. Die erkannten Felder kannst du vor
                  dem Übernehmen prüfen.
                </p>
              )}
              <PhotoSource
                hasPhoto={photo !== null}
                disabled={phase === 'recognizing' || opening}
                cameraInput={cameraInput}
                onFile={onFile}
                onCamera={(e) => void onCamera(e)}
              />
            </div>
          </CardContent>
        </Card>

        <div className="flex flex-col gap-4">
          {phase === 'pick' && (
            <Button variant="ghost" size="sm" className="self-start" onClick={() => setPhase('review')}>
              Ohne Foto selbst ausfüllen
            </Button>
          )}
          {/* Always mounted, so screen readers announce the text when it appears. */}
          <div role="status" className="flex items-center gap-2 text-muted-foreground empty:hidden">
            {(opening || phase === 'recognizing') && (
              <>
                <Spinner className="size-4" />
                {opening ? 'Foto wird geöffnet …' : 'Text wird erkannt …'}
              </>
            )}
          </div>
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
            <Card className="py-0">
              <CardContent className="flex flex-col gap-4 p-4 phone:p-3.5">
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
                {photo !== null && (
                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor="photo-as-image">Foto als Rezeptbild verwenden</Label>
                    <TouchSwitch id="photo-as-image" checked={usePhoto} onCheckedChange={setUsePhoto} />
                  </div>
                )}
                <Button className="mt-2 self-end touch:h-10" onClick={accept}>
                  Übernehmen
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
      {cropDialog}
    </Page>
  )
}

function PhotoSource({
  hasPhoto,
  disabled,
  cameraInput,
  onFile,
  onCamera,
}: {
  hasPhoto: boolean
  disabled: boolean
  cameraInput: RefObject<HTMLInputElement>
  onFile: (e: ChangeEvent<HTMLInputElement>) => void
  onCamera: (e: MouseEvent<HTMLButtonElement>) => void
}) {
  // In a browser on Android the file chooser may leave out the camera (#962).
  const androidWeb = isAndroid() && !isNative()
  const camera = isNative() || androidWeb
  return (
    <div className="flex flex-wrap gap-2">
      {camera && (
        <Button variant="outline" size="sm" disabled={disabled} onClick={onCamera}>
          <Camera aria-hidden />
          Foto aufnehmen
        </Button>
      )}
      {androidWeb && (
        // eslint-disable-next-line no-restricted-syntax -- native camera picker, @postxl/ui-components has no file input
        <input
          ref={cameraInput}
          type="file"
          accept="image/*"
          capture="environment"
          aria-label="Foto aufnehmen"
          className="hidden"
          disabled={disabled}
          onChange={onFile}
        />
      )}
      {/* No `capture`: phones would then open only the camera. */}
      {/* eslint-disable-next-line no-restricted-syntax -- native file picker, @postxl/ui-components has no file input */}
      <input
        id="recipe-photo"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="peer sr-only"
        disabled={disabled}
        onChange={onFile}
      />
      {/* The input is the focus and disabled target: the label shows both for it. */}
      <Button
        asChild
        variant={camera ? 'ghost' : 'outline'}
        size="sm"
        className="peer-focus-visible:border-ring peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50 peer-disabled:pointer-events-none peer-disabled:opacity-50"
      >
        <label htmlFor="recipe-photo">
          <ImagePlus aria-hidden />
          {hasPhoto ? 'Anderes Foto' : 'Foto auswählen'}
        </label>
      </Button>
    </div>
  )
}

// Created and revoked per photo in one effect, so StrictMode's second run gets a URL of its own. The URL is only
// returned for the photo it belongs to: right after a change the old one is already revoked.
function usePreviewUrl(photo: Blob | null): string | null {
  const [preview, setPreview] = useState<{ photo: Blob; url: string } | null>(null)
  useEffect(() => {
    if (!photo) return
    const url = URL.createObjectURL(photo)
    setPreview({ photo, url })
    return () => URL.revokeObjectURL(url)
  }, [photo])
  return preview && preview.photo === photo ? preview.url : null
}
