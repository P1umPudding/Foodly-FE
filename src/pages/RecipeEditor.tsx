import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { Alert, AlertDescription, AlertTitle, Button, cn, Spinner, toast } from '@postxl/ui-components'
import { EditorSkeleton } from '../components/editor/EditorSkeleton'
import { SAFE_BOTTOM } from '../components/editor/layout'
import { RecipeLoadError } from '../components/recipe/RecipeLoadError'
import { AlertTriangle, Plus } from 'lucide-react'
import { foodly } from '../api'
import { errorMessage } from '../lib/errorMessage'
import { isRemovedConflict, isStaleError, STALE_RECIPE_TEXT } from '../api/offline/conflicts'
import { trackPendingSave } from '../api/pendingSaves'
import { useRequest } from '../hooks/useRequest'
import { useHasAppHistory } from '../hooks/useHasAppHistory'
import { useCategories, useCurrentUserId, useTags } from '../catalog/CatalogProvider'
import { useCategoryActions } from '../catalog/useCategoryActions'
import { canEdit } from '../editor/access'
import { canAddTo, isOwnCategory } from '../api/views'
import { addImage, emptyDraft, move, newSection, sizeNumberError, toCreateRecipe, toDraft } from '../editor/draft'
import type { Draft } from '../editor/draft'
import {
  draftFromImported,
  importedNutrition,
  readImported,
  type ImageReader,
  type ImportedDraft,
} from '../editor/imported'
import { patiently, refused } from '../import/uploads'
import { useLeaveGuard } from '../editor/useLeaveGuard'
import { handedPhoto, releasePhoto } from '../editor/photoHandoff'
import { useAutosave } from '../editor/useAutosave'
import { UploadCleanup, imageIdsOf } from '../editor/uploadCleanup'
import { BasicsCard } from '../components/editor/BasicsCard'
import { CategoryField } from '../components/editor/CategoryField'
import { KeyboardBar } from '../components/editor/KeyboardBar'
import { EditorSidebar, type ImageImport } from '../components/editor/EditorSidebar'
import { SectionEditor } from '../components/editor/SectionEditor'
import { SaveStatusIndicator } from '../components/editor/SaveStatus'
import { HeaderActions } from '../components/shell/PageHeader'
import { Page } from '../components/shell/Page'
import { TriggerButton } from '../components/TriggerButton'
import { ImportRecipeDialog } from '../components/editor/ImportRecipeDialog'
import { DiscardDraftDialog } from '../components/editor/DiscardDraftDialog'
import { TagFieldContext } from '../editor/tagField'
import { sameTag } from '../api/tags'
import { ADD_BUTTON_LOOK } from '../components/editor/addButton'
import type { ImageId, ImageRef, RecipeId, UserCategoryId } from '../api/protocol'
import { HEADER_HIT } from '../components/shell/headerHit'

// Brings the ZIP library, and only „Aus Datei“ needs it.
const ImportFileDialog = lazy(() =>
  import('../components/import/ImportFileDialog').then((m) => ({ default: m.ImportFileDialog })),
)

export function RecipeEditor() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const currentUserId = useCurrentUserId()
  const categories = useCategories()
  const { addRecipe: addToCategory } = useCategoryActions()
  // A save carrying a tag created here (#568) has made it a server tag: the catalog reloads to take its counts.
  const { hasLocal: hasLocalTags, refresh: refreshTags } = useTags()

  // One component, two modes. `recipeId` is null on /recipes/new for the editor's whole life (Anlegen leaves for the
  // detail page, and the route remounts per id), and that null is exactly what keeps autosave switched off.
  const recipeId: RecipeId | null = id ? Number(id) : null
  const isNew = id === undefined
  // „Kopie erstellen“ (#542): a new recipe that starts as a draft of this one. Nothing reaches the server before
  // Anlegen, which creates it via POST /recipes/{id}/copy so the source's images are kept without an upload.
  const [copyOf] = useState(() => (isNew ? copySourceId(location.search) : null))

  // In copy mode `loaded` is the source, not the recipe being edited.
  const {
    status,
    data: loaded,
    error,
    reload,
  } = useRequest(
    () => (isNew ? (copyOf === null ? Promise.resolve(null) : foodly.getRecipe(copyOf)) : foodly.getRecipe(Number(id))),
    [id],
  )
  const copySource = copyOf === null ? null : loaded
  // Categories of a recipe not created yet (#637), assigned after Anlegen. null: untouched, which for a copy means the
  // source's categories.
  const [pickedCategories, setPickedCategories] = useState<UserCategoryId[] | null>(null)
  const startCategories = copySource
    ? categories.list.filter((c) => isOwnCategory(c) && c.recipes.includes(copySource.id)).map((c) => c.id)
    : []
  const shownCategories = pickedCategories ?? startCategories
  const categoriesChanged =
    pickedCategories !== null &&
    (pickedCategories.length !== startCategories.length || pickedCategories.some((c) => !startCategories.includes(c)))

  // A new recipe may start from an import handed over in router state (photo #359, URL #358). Read once: the options
  // to start from elsewhere only show on an editor that started empty.
  const [incoming] = useState(() => (isNew ? readImported(location.state) : null))
  const [draft, setDraft] = useState<Draft | null>(
    isNew && copyOf === null ? (incoming ? draftFromImported(incoming) : emptyDraft()) : null,
  )
  // A tag created from a text field (#569) joins the recipe's tags, so the save creates it (editor/tagField.ts).
  const tagField = useMemo(
    () => ({
      addRecipeTag: (id: string) =>
        setDraft((d) => (d === null || d.tags.some((t) => sameTag(t, id)) ? d : { ...d, tags: [...d.tags, id] })),
    }),
    [],
  )
  // Uploaded at Anlegen: the photo of „Rezept aus Foto“, when it should become the recipe image (#400), or the images of
  // an imported file (#647).
  const [photos, setPhotos] = useState<ImageReader[]>(() => {
    const photo = incoming?.photoId ? handedPhoto(incoming.photoId) : null
    return photo === null ? [] : [() => Promise.resolve(photo)]
  })
  const uploadedPhotos = useRef(new Map<ImageReader, ImageRef>())
  // This session's uploads that aren't saved (#555). `lastSaved` is the recipe's image state on the server as far as
  // the editor knows: what it loaded, then what each save sent.
  const [uploads] = useState(() => new UploadCleanup(foodly.deleteImage))
  const lastSaved = useRef<ImageId[]>([])
  const draftRef = useRef<Draft | null>(null)
  // What a save still running when the editor goes (the unmount flush, Anlegen) may yet keep.
  const unmountFlush = useRef<Promise<void> | null>(null)
  const creation = useRef<Promise<unknown> | null>(null)
  const uploadedNow = (image: ImageRef) => {
    uploads.track(image)
    return image
  }
  // A discarded draft lets go of the photo too (several MB); the `photos` state keeps its own reference meanwhile.
  useEffect(() => {
    return () => {
      if (incoming?.photoId) releasePhoto(incoming.photoId)
    }
  }, [incoming])
  // What a new recipe started with: any edit replaces the draft object, so "changed" is a reference check. A copy
  // starts once its source has loaded.
  const [startDraft, setStartDraft] = useState(draft)
  // Sent once with Anlegen (the create body); the editor never edits it, so later saves leave it alone.
  const [imported, setImported] = useState<ImportedDraft | null>(incoming)
  // „Neues Rezept“ → „Aus Link“ (#644) opens the URL import on top of an empty new recipe. The parameter stays in the
  // URL: replacing the entry would remount the editor (RecipeEditorRoute keys per entry) and drop the imported draft.
  // „Aus Datei“ (#647) works the same way.
  const [importOpen, setImportOpen] = useState<'url' | 'file' | null>(() => {
    const from = isNew && copyOf === null ? new URLSearchParams(location.search).get('import') : null
    return from === 'url' || from === 'file' ? from : null
  })
  const importedOnce = useRef(false)
  // A link shared to Foodly (#645, /share) comes along and is fetched at once.
  const [sharedUrl] = useState(() => {
    const url = new URLSearchParams(location.search).get('url')?.trim() ?? ''
    return /^https?:\/\/\S+$/i.test(url) ? url : undefined
  })
  // The source's image (#394) follows the import: loading holds Anlegen, a failure leaves a hint in the image block.
  const [imageImport, setImageImport] = useState<ImageImport>(null)
  const imageAbort = useRef<AbortController | null>(null)
  useEffect(() => {
    return () => imageAbort.current?.abort()
  }, [])
  const stopImageImport = () => {
    imageAbort.current?.abort()
    imageAbort.current = null
    setImageImport(null)
  }
  const importImage = async (url: string) => {
    const controller = new AbortController()
    imageAbort.current = controller
    setImageImport({ status: 'loading' })
    try {
      const image = uploadedNow(await foodly.importImage(url, controller.signal))
      if (controller.signal.aborted) return
      setDraft((d) => (d === null ? d : addImage(d, image)))
      setImageImport(null)
    } catch {
      if (controller.signal.aborted) return
      setImageImport({ status: 'failed', url })
    } finally {
      if (imageAbort.current === controller) imageAbort.current = null
    }
  }
  const onImported = (imported: ImportedDraft) => {
    importedOnce.current = true
    stopImageImport()
    setDraft(draftFromImported(imported))
    setImported(imported)
    setPhotos(imported.photos ?? [])
    toast.success('Rezept importiert – bitte prüfen.')
    if (imported.imageUrl) void importImage(imported.imageUrl)
  }
  const loadedDraft = useRef<Draft | null>(null)
  // Set when the server refused this recipe's offline change (#392): from then on nothing of the refused draft may be
  // saved, neither by the debounce nor by the unmount flush nor by a follow-up. Checked inside the save itself, since
  // the editor may unmount (navigation in the same batch) before autosave sees `enabled` go false.
  const discarding = useRef(false)
  // Aborted with the draft, so a save already under way is dropped too; the next save starts a fresh one.
  const saveAbort = useRef<AbortController | null>(null)
  // 'stale': changed elsewhere meanwhile (#558), also online; 'offline': any other refused offline change (#392).
  const [rejectedNotice, setRejectedNotice] = useState<'offline' | 'stale' | null>(null)
  // The updatedAt this draft builds on (#558): from the loaded recipe, then from each saved answer. Offline the answer
  // carries the cached copy's stamp, or none.
  const baseUpdatedAt = useRef<string | undefined>(undefined)
  // Focus target after a section's "Entfernen": its menu trigger is gone.
  const addSection = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!loaded) return
    const next = toDraft(loaded)
    loadedDraft.current = next
    baseUpdatedAt.current = loaded.updatedAt ?? undefined
    lastSaved.current = imageIdsOf(next)
    uploads.protect(lastSaved.current)
    discarding.current = false
    setDraft(next)
    if (copyOf !== null) setStartDraft(next)
  }, [loaded, uploads, copyOf])

  useEffect(() => {
    draftRef.current = draft
    if (draft) uploads.observe(imageIdsOf(draft))
  })

  // The notice stays through the reload and goes with the user's first edit after it.
  useEffect(() => {
    if (draft !== null && draft !== loadedDraft.current) setRejectedNotice(null)
  }, [draft])

  // An invalid portion count must never be saved, yet the field has to keep what was typed. So autosave gets
  // the last valid draft: while the count is invalid nothing new is sent, and the first valid draft after it
  // (carrying every edit made meanwhile) is. Adjusted during render, so a freshly loaded draft and autosave
  // switching on still land in one commit (useAutosave's contract). Old data loaded with an invalid count leaves
  // `savable` null, so the autosave baseline is null and the first valid draft is saved.
  const sizeError = draft ? sizeNumberError(draft) : null
  const [savable, setSavable] = useState(draft)
  if (sizeError === null && savable !== draft) setSavable(draft)

  // Edits held back by an invalid count are lost when the editor is left: warn on tab close, toast on leaving.
  // Untouched old data (draft still the loaded one) and new recipes (never autosaved) have nothing to lose.
  const unsavedInvalid = recipeId !== null && sizeError !== null && draft !== savable && draft !== loadedDraft.current
  const unsavedInvalidRef = useRef(false)
  useEffect(() => {
    unsavedInvalidRef.current = unsavedInvalid
  })
  // A new draft that isn't created yet (#400) and photos still uploading (#453), set below. An upload that lands after
  // the editor left is dropped: in-app ways out wait for it (useLeaveGuard), the browser's back button can't, so that
  // one gets a toast. Not after „Verwerfen“: the draft and its photos are meant to go.
  const draftAtRiskRef = useRef(false)
  const uploadingRef = useRef(false)
  const leavingByDiscard = useRef(false)
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (unsavedInvalidRef.current || draftAtRiskRef.current || uploadingRef.current) e.preventDefault()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      if (unsavedInvalidRef.current) toast.error('Änderungen nicht gespeichert – Portionen prüfen.')
      if (uploadingRef.current && !leavingByDiscard.current) toast.error('Fotos nicht gespeichert – Upload lief noch.')
    }
  }, [])

  // Anyone who can read a recipe may copy it.
  const editable = loaded === null || copyOf !== null ? true : canEdit(loaded, currentUserId)

  // `draft !== null` matters: autosave must stay off until the recipe has loaded,
  // otherwise the null -> loaded transition would be saved back as if it were an edit.
  const {
    status: saveStatus,
    retry,
    flush,
    reset: resetAutosave,
  } = useAutosave(
    savable,
    async (value) => {
      if (discarding.current || value === null || recipeId === null) return
      saveAbort.current ??= new AbortController()
      const { signal } = saveAbort.current
      try {
        const saved = await foodly.updateRecipe(recipeId, toCreateRecipe(value), {
          signal,
          baseUpdatedAt: baseUpdatedAt.current,
        })
        if (signal.aborted) return
        if (hasLocalTags(value.tags)) refreshTags()
        if (saved.updatedAt) baseUpdatedAt.current = saved.updatedAt
        lastSaved.current = imageIdsOf(value)
        uploads.release(lastSaved.current, draftRef.current ? imageIdsOf(draftRef.current) : [])
      } catch (e) {
        // Dropped by a conflict: autosave was reset with it and ignores how this save ends.
        if (!signal.aborted) throw e
      }
    },
    {
      enabled: draft !== null && recipeId !== null && editable,
      // The unmount-flush save outlives the component that would have shown
      // its status, so a failure needs a channel that doesn't need one.
      // A recipe changed elsewhere already has its conflict toast and entry.
      onFlushError: (e) => {
        if (!isStaleError(e)) toast.error('Änderungen konnten nicht gespeichert werden.')
      },
      // Leaving any other way than "Fertig" doesn't wait for the save; the next page's
      // read of this recipe waits instead.
      onUnmountFlush: (done) => {
        if (recipeId !== null) trackPendingSave(recipeId, done)
        unmountFlush.current = done
      },
    },
  )

  // Leaving: once the last save (or Anlegen, still running) has ended, uploads it doesn't hold are deleted. Declared
  // after useAutosave, so its unmount flush has handed over its chain when this cleanup runs. The mount count keeps a
  // StrictMode remount from being closed by the simulated unmount before it.
  const mounts = useRef(0)
  useEffect(() => {
    const mount = ++mounts.current
    uploads.reopen()
    return () => {
      const pending = Promise.allSettled([unmountFlush.current, creation.current])
      unmountFlush.current = null
      void pending.finally(() => {
        // eslint-disable-next-line react-hooks/exhaustive-deps -- the latest mount is the point: a remount since then wins
        if (mounts.current === mount) uploads.close(lastSaved.current)
      })
    }
  }, [uploads])

  // A conflict for this recipe (also under its temp id): the draft goes, the server's state comes back. A recipe that
  // is gone (rejected create, 404) leaves for the list; the shell's conflict toast says so and links the entry.
  // A save still running is called back (#427): it neither reaches the queue nor reports „Gespeichert“. Limits: a PUT
  // already on the wire (also one sent in the moment the refused op left the queue, just before this event) or a save
  // whose queue step came before the rejection can't be. Such a queued edit, like any edit queued after the refused
  // one, keeps the local copy, so the reload shows that instead of the server's. Not so for a recipe changed elsewhere
  // (#558): the queue takes the later edits of it into the one entry and the reload shows the server's state.
  useEffect(() => {
    if (recipeId === null) return
    return foodly.offline.onQueueEvent((event) => {
      if (event.type !== 'conflict') return
      const { conflict, kind } = event
      const mine =
        (kind === 'create' && conflict.tempId === recipeId) ||
        (kind === 'update' && conflict.recipeId === foodly.offline.resolveId(recipeId))
      if (!mine) return
      discarding.current = true
      saveAbort.current?.abort()
      saveAbort.current = null
      resetAutosave()
      // A 403 on a save means no more edit rights, not necessarily no access: the detail page shows what's left.
      if (kind === 'update' && conflict.status === 403) {
        void navigate(`/recipes/${foodly.offline.resolveId(recipeId)}`, { replace: true })
        return
      }
      if (isRemovedConflict(conflict)) {
        void navigate('/recipes', { replace: true })
        return
      }
      setRejectedNotice(conflict.message === STALE_RECIPE_TEXT ? 'stale' : 'offline')
      setDraft(null)
      reload()
    })
  }, [recipeId, navigate, reload, resetAutosave])

  // StrictMode-safe: re-armed on every (re)mount, like `mounted` in useAutosave.
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  // The header's back arrow on the detail page walks back through history, so Fertig must not leave the editor behind
  // the detail: otherwise Zurück -> editor -> Fertig -> detail -> Zurück would loop and never reach the list. `fromDetail` is
  // set only by RecipeDetail's Bearbeiten link, so the entry right behind this one is that detail page.
  const openedFromDetail = (location.state as { fromDetail?: unknown } | null)?.fromDetail === true
  const hasAppHistory = useHasAppHistory()
  const leaveToDetail = () => {
    if (openedFromDetail && hasAppHistory()) void navigate(-1)
    else void navigate(`/recipes/${recipeId}`, { replace: true })
  }

  // Whoever cancels „Aus Link“ or „Aus Datei“ didn't want an empty recipe: back to where the menu was opened.
  const closeImport = () => {
    setImportOpen(null)
    if (importedOnce.current) return
    if (hasAppHistory()) void navigate(-1)
    else void navigate('/recipes/new', { replace: true })
  }

  const [uploading, setUploading] = useState(false)
  // Updated only while mounted: ImageManager's own unmount reports „not uploading“, which mustn't reach the toast.
  useEffect(() => {
    uploadingRef.current = uploading
  })

  // "Fertig" waits for the save: the detail page re-fetches on mount, and a GET
  // that overtakes a still-running PUT would show the old recipe.
  const [finishing, setFinishing] = useState(false)
  const finishingRef = useRef(false)
  const finish = async () => {
    // aria-disabled (not disabled) keeps focus on the button, so clicks still arrive: drop repeats here.
    if (finishingRef.current || sizeError !== null || uploading) return
    finishingRef.current = true
    setFinishing(true)
    try {
      await flush()
      // Left via another route meanwhile: don't pull the user back. A conflict meanwhile: the draft was not saved.
      if (alive.current && !discarding.current) {
        leaveToDetail()
        // Stay locked: going back unmounts only on popstate, and a repeat in between would step back twice.
        return
      }
    } catch {
      // The save status indicator already shows the error with a retry.
    }
    finishingRef.current = false
    if (alive.current) setFinishing(false)
  }

  // While the POST runs the form is locked (edits made meanwhile would not be in the POST), but the user may still leave
  // via the sidebar or Back: the recipe is created anyway, without pulling them back into the editor.
  const [creating, setCreating] = useState(false)
  const creatingRef = useRef(false)
  const cannotCreate =
    draft === null || draft.name.trim() === '' || sizeError !== null || uploading || imageImport?.status === 'loading'

  const create = async () => {
    // aria-disabled keeps the button focusable, so Enter/Space still arrive here: guard everything again.
    if (!draft || creatingRef.current || cannotCreate) return
    creatingRef.current = true
    setCreating(true)
    // Covers the photo upload before the POST too: leaving meanwhile must not delete what the create will send.
    let settle!: () => void
    creation.current = new Promise<void>((resolve) => (settle = resolve))
    try {
      // Before the recipe, so it is created with its image. Kept: a retry after a failed create doesn't upload again.
      let photosFailed = 0
      let withPhoto = draft
      for (const read of photos) {
        try {
          let image = uploadedPhotos.current.get(read)
          if (!image) {
            const photo = await read()
            if (photo === null) {
              photosFailed++
              continue
            }
            const upload = () => foodly.uploadImage(photo)
            image = uploadedNow(await (imported?.photos ? patiently(upload) : upload()))
            uploadedPhotos.current.set(read, image)
          }
          // The same bytes get the same image: a file may list one twice.
          if (!imageIdsOf(withPhoto).includes(image.id)) withPhoto = addImage(withPhoto, image)
        } catch (e) {
          // An imported file's images are part of the recipe: only one that can't be had is left out, while a lost
          // connection keeps the draft for another try. A single photo never holds the recipe up.
          const lost = refused(e) || (e instanceof Error && e.name === 'RecipeFileError')
          if (imported?.photos && !lost) throw e
          photosFailed++
        }
      }
      const body = toCreateRecipe(withPhoto)
      const nutrition = imported ? importedNutrition(imported, body) : undefined
      // A copy keeps the source's values while they keep their meaning: per portion with a count, else the whole recipe.
      const copiedNutrition =
        copySource?.nutrition && (body.sizeNumber !== null) === (copySource.sizeNumber !== null)
          ? copySource.nutrition
          : undefined
      const recipe = copySource
        ? await foodly.copyRecipe(copySource.id, { ...body, ...(copiedNutrition && { nutrition: copiedNutrition }) })
        : await foodly.createRecipe({ ...body, ...(nutrition && { nutrition }) })
      lastSaved.current = imageIdsOf(withPhoto)
      // Removed before Anlegen: no recipe holds them.
      uploads.release(lastSaved.current)
      // Also after a failed upload: the recipe exists now, the photo has had its chance.
      if (incoming?.photoId) releasePhoto(incoming.photoId)
      if (photosFailed > 0) {
        toast.error(
          photos.length === 1
            ? 'Rezept angelegt, das Foto konnte nicht hochgeladen werden.'
            : `Rezept angelegt, ${photosFailed} von ${photos.length} Bildern konnten nicht hochgeladen werden.`,
        )
      }
      // Its own request (#831). The recipe exists by now, so a failure is only told.
      const rating = imported?.rating
      if (rating !== undefined) {
        try {
          await patiently(() => foodly.rateImported(recipe.id, rating))
        } catch {
          toast.error('Rezept angelegt, deine Bewertung konnte nicht übernommen werden.')
        }
      }
      // Set by the client (#541, #637), through the catalog so the list, sidebar and Start sort the recipe in at once.
      // Untouched, a copy goes into the own categories of its source only: sharing it is the user's choice (#885).
      // Offline the writes queue under the temp id, which the queue swaps for the real one after the upload; one after
      // another, since each offline write rewrites the whole cached category list.
      if (copySource || pickedCategories?.length) {
        try {
          const fresh = (await foodly.listCategories()).filter(canAddTo)
          const wanted =
            pickedCategories ??
            fresh.filter((c) => isOwnCategory(c) && c.recipes.includes(copySource!.id)).map((c) => c.id)
          let failed = false
          for (const c of fresh) {
            // One refused (full, no longer an editor) must not keep the recipe out of the others.
            if (wanted.includes(c.id) && !c.recipes.includes(recipe.id))
              await addToCategory(c.id, recipe.id).catch(() => (failed = true))
          }
          // Gone meanwhile, or (offline) missing from the stored list.
          if (failed || wanted.some((id) => !fresh.some((c) => c.id === id))) throw new Error('not in every category')
        } catch {
          toast.error(
            copySource
              ? 'Kopie angelegt, Kategorien konnten nicht übernommen werden.'
              : 'Rezept angelegt, Kategorien konnten nicht zugeordnet werden.',
          )
        }
      }
      if (hasLocalTags(draft.tags)) refreshTags()
      // replace: Back leads to where the user came from, not to the empty new-recipe editor.
      if (alive.current) void navigate(`/recipes/${recipe.id}`, { replace: true })
    } catch (e) {
      const what = copySource ? 'Kopie' : 'Rezept'
      toast.error(`${what} konnte nicht angelegt werden: ${errorMessage(e, 'unbekannter Fehler')}`)
    } finally {
      settle()
      creatingRef.current = false
      if (alive.current) setCreating(false)
    }
  }

  // Nothing is saved before Anlegen, so leaving a new recipe that was imported or edited asks first (#400). Not while
  // Anlegen runs: leaving then is fine, the recipe is created anyway.
  const draftAtRisk =
    isNew && !creating && draft !== null && (incoming !== null || draft !== startDraft || categoriesChanged)
  useEffect(() => {
    draftAtRiskRef.current = draftAtRisk
  })
  // „Entwurf verwerfen?“ wins over waiting for photos: discarding drops them anyway.
  const leave = useLeaveGuard(
    draftAtRisk || uploading,
    uploading && !draftAtRisk
      ? () => toast.info('Fotos werden noch hochgeladen – bitte warten.', { id: 'photos-uploading' })
      : undefined,
  )

  // The shell header shows the title visibly; the sr-only h1 keeps one page heading for screen readers,
  // also while loading and on error.
  const heading = <h1 className="sr-only">{isNew ? 'Neues Rezept' : 'Rezept bearbeiten'}</h1>
  // The live region stays mounted (same slot in the error, loading and form branches, so React keeps the node) and
  // only its content changes: screen readers often skip a region that appears together with its text.
  const notice = (
    <div role="status">
      {rejectedNotice && (
        <Alert className="mb-5">
          <AlertTriangle />
          {rejectedNotice === 'stale' ? (
            <>
              <AlertTitle>Das Rezept wurde inzwischen an anderer Stelle geändert</AlertTitle>
              <AlertDescription>
                Deine Änderung findest du im Profil unter „Nicht übernommene Änderungen“. Hier siehst du den aktuellen
                Stand.
              </AlertDescription>
            </>
          ) : (
            <>
              <AlertTitle>Deine Offline-Änderung wurde abgelehnt</AlertTitle>
              <AlertDescription>Hier siehst du wieder den gespeicherten Stand.</AlertDescription>
            </>
          )}
        </Alert>
      )}
    </div>
  )

  const patch = (p: Partial<Draft>) => setDraft((d) => (d === null ? d : { ...d, ...p }))

  // The same card as on the detail page: no access is final, "not found" and "server unreachable" get a retry.
  if (status === 'error') {
    return (
      <Page className={`pb-10 ${SAFE_BOTTOM}`}>
        {heading}
        {notice}
        <RecipeLoadError
          error={error}
          onRetry={reload}
          extraAction={
            <Button asChild variant="outline" size="sm">
              <Link to="/recipes">Zur Liste</Link>
            </Button>
          }
        />
      </Page>
    )
  }

  if (!editable) {
    return (
      <div className={`mx-auto max-w-3xl px-6 py-10 ${SAFE_BOTTOM}`}>
        {heading}
        <Alert variant="destructive">
          <AlertTitle>Kein Zugriff</AlertTitle>
          <AlertDescription className="flex flex-col gap-2">
            <span>Dieses Rezept darfst du nur ansehen.</span>
            <Button asChild variant="outline" size="sm">
              <Link to={`/recipes/${id}`}>Zum Rezept</Link>
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    )
  }

  if (draft === null) {
    return (
      <Page className={`pb-10 ${SAFE_BOTTOM}`}>
        {heading}
        {notice}
        <EditorSkeleton data-testid="editor-skeleton" />
      </Page>
    )
  }

  return (
    <Page className={`pb-10 ${SAFE_BOTTOM}`}>
      {heading}
      {notice}

      {/* `contents`: the fieldset only disables its controls during Anlegen, it adds no box of its own. */}
      <TagFieldContext.Provider value={tagField}>
        <fieldset disabled={creating} className="contents">
          {/* Desktop: main column + side column (mockup `.editor`). Phone: both columns dissolve into one flow, ordered
              by the side column's blocks (images first, notes/source/hint last). DOM order stays main → side.
              `phone:items-stretch`: the desktop `items-start` would shrink that flow's blocks to their content (#407). */}
          <div className="grid grid-cols-[minmax(0,1fr)_280px] items-start gap-8 phone:flex phone:flex-col phone:items-stretch phone:gap-5">
            <div className="flex flex-col gap-[18px] phone:contents">
              <BasicsCard
                draft={draft}
                onChange={patch}
                categories={
                  <CategoryField
                    target={
                      recipeId === null
                        ? { kind: 'local', selected: shownCategories, onChange: setPickedCategories }
                        : { kind: 'recipe', recipeId }
                    }
                    disabled={creating}
                  />
                }
              />

              {draft.sections.map((section, i) => (
                <SectionEditor
                  key={section.key}
                  section={section}
                  index={i}
                  total={draft.sections.length}
                  onChange={(next) =>
                    patch({ sections: draft.sections.map((s) => (s.key === section.key ? next : s)) })
                  }
                  onUp={() => patch({ sections: move(draft.sections, section.key, -1) })}
                  onDown={() => patch({ sections: move(draft.sections, section.key, 1) })}
                  onRemove={() => patch({ sections: draft.sections.filter((s) => s.key !== section.key) })}
                  onRemovedFocus={() => addSection.current?.focus()}
                  showTimerHint={i === 0}
                />
              ))}

              <div className="flex flex-col gap-1.5">
                <TriggerButton
                  ref={addSection}
                  variant="outline"
                  className={`w-full gap-1.5 touch:h-10 ${ADD_BUTTON_LOOK}`}
                  onClick={() => patch({ sections: [...draft.sections, newSection()] })}
                >
                  <Plus className="size-4" />
                  Abschnitt hinzufügen
                </TriggerButton>
                <p className="text-xs text-muted-foreground">
                  Abschnitte nur, wenn das Rezept Teile hat (z. B. Soße und Pasta). Ein Abschnitt ohne Namen ist der
                  Normalfall.
                </p>
              </div>
            </div>

            {/* top: header (60 px) + the page's top padding. */}
            <div className="sticky top-[84px] flex flex-col gap-[22px] phone:contents">
              <EditorSidebar
                draft={draft}
                onChange={patch}
                onAddImage={(image) => {
                  uploadedNow(image)
                  setDraft((d) => (d === null ? d : addImage(d, image)))
                  // A photo of their own answers the hint; a still-loading import keeps holding Anlegen.
                  setImageImport((state) => (state?.status === 'failed' ? null : state))
                }}
                onUploadingChange={setUploading}
                uploadDisabled={finishing}
                imageImport={imageImport}
                onSkipImageImport={stopImageImport}
                photosPending={photos.length}
              />
            </div>
          </div>
        </fieldset>
      </TagFieldContext.Provider>

      <HeaderActions>
        {isNew ? (
          <>
            <Button
              onClick={() => void create()}
              aria-disabled={creating || cannotCreate}
              aria-busy={creating}
              className={cn(
                HEADER_HIT,
                'gap-1.5 aria-disabled:pointer-events-none aria-disabled:opacity-50 touch:h-10',
              )}
            >
              {creating && <Spinner className="size-4" />}
              Anlegen
            </Button>
          </>
        ) : (
          <>
            {/* A save of the last valid draft still running, or failed with its retry, stays visible next to the hint. */}
            {/* After a discarded draft, idle would read „Gespeichert“ for a change that was never saved. */}
            {(sizeError === null || saveStatus.state === 'saving' || saveStatus.state === 'error') &&
              !(rejectedNotice !== null && saveStatus.state === 'idle') && (
                <SaveStatusIndicator status={saveStatus} onRetry={retry} />
              )}
            {/* Polite, not an alert: it flips while typing; the field's own error text waits for blur. Always mounted
                (the header slot is too), since screen readers often skip a live region that appears together with its
                text. (Old data invalid on load is the exception; there the field shows its error at once.) */}
            <span role="status" className="flex items-center gap-1.5 text-sm text-destructive">
              {sizeError !== null && (
                <>
                  <AlertTriangle className="size-4 shrink-0" />
                  <span className="phone:sr-only">
                    {saveStatus.state === 'error' ? 'Portionen prüfen' : 'Nicht gespeichert – Portionen prüfen'}
                  </span>
                </>
              )}
            </span>
            <Button
              onClick={() => void finish()}
              aria-disabled={finishing || sizeError !== null || uploading}
              aria-busy={finishing}
              className={cn(
                HEADER_HIT,
                'gap-1.5 aria-disabled:pointer-events-none aria-disabled:opacity-50 touch:h-10',
              )}
            >
              {finishing && <Spinner className="size-4" />}
              Fertig
            </Button>
          </>
        )}
      </HeaderActions>

      <DiscardDraftDialog
        open={leave.asking}
        onStay={leave.stay}
        onDiscard={() => {
          leavingByDiscard.current = true
          leave.discard()
        }}
      />

      {importOpen === 'url' && (
        <ImportRecipeDialog open onClose={closeImport} onImported={onImported} initialUrl={sharedUrl} />
      )}
      {importOpen === 'file' && (
        <Suspense fallback={null}>
          <ImportFileDialog
            onClose={closeImport}
            onImported={onImported}
            onFinished={() => void navigate('/recipes', { replace: true })}
          />
        </Suspense>
      )}
      {/* Touch: „Tag einfügen“ over the keyboard while a text field is focused (#642). */}
      <KeyboardBar />
    </Page>
  )
}

function copySourceId(search: string): RecipeId | null {
  const id = Number(new URLSearchParams(search).get('copyOf'))
  // Negative: a recipe created offline, still under its temp id (copyRecipe resolves it).
  return Number.isInteger(id) && id !== 0 ? id : null
}
