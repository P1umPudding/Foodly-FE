// „Profil bearbeiten“ (#576): name and profile picture, in the shell of GroupEditDialog (dialog on the desktop, bottom
// sheet on the phone). A new photo is cut square in the dialog and only rendered and uploaded on „Speichern“. Each part
// that went through lands in the catalog at once, so a retry after a partial failure only sends what is still open.
// The caller keys it per opening.
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from 'react'
import { ImagePlus, KeyRound, Loader2, Trash2, X } from 'lucide-react'
import {
  Alert,
  AlertDescription,
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  SheetClose,
} from '@postxl/ui-components'
import { ApiError, foodly } from '../../api'
import { userImageSrc } from '../../api/assets'
import { decodeImage, renderProfilePicture, type SquareCrop } from '../../api/profilePicture'
import type { User } from '../../api/protocol'
import { useSetMe } from '../../catalog/CatalogProvider'
import { useFocusOnOpen } from '../../hooks/useFocusOnOpen'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import { isNative } from '../../native/platform'
import { BottomSheet, BottomSheetRoot } from '../BottomSheet'
import { profileName } from '../shell/profileName'
import { AvatarCropper } from './AvatarCropper'
import type { Size } from './crop'

export const PROFILE_NAME_MAX = 60
const TITLE = 'Profil bearbeiten'
const DESCRIPTION = 'Name und Profilbild'
const NAME_MISSING = 'Gib deinen Namen ein.'
const NAME_REJECTED = 'Dieser Name geht nicht. Er darf höchstens 60 Zeichen haben.'
const SAVE_FAILED = 'Speichern hat nicht geklappt. Bitte versuch es noch einmal.'
const PHOTO_UNREADABLE = 'Dieses Bild lässt sich nicht öffnen. Nimm ein JPEG-, PNG- oder WEBP-Bild.'

type NewPhoto = { src: string; bitmap: ImageBitmap; size: Size }
type Picture = { kind: 'keep' } | { kind: 'remove' } | ({ kind: 'new' } & NewPhoto)
type NameError = typeof NAME_MISSING | typeof NAME_REJECTED

export function ProfileEditDialog({
  open,
  onClose,
  me,
  onCloseAutoFocus,
  onChangePassword,
}: {
  open: boolean
  onClose: () => void
  me: User
  onCloseAutoFocus?: (e: Event) => void
  // „Passwort ändern…“ (#685): the caller closes this dialog and opens the password one.
  onChangePassword?: () => void
}) {
  const isDesktop = useIsDesktop()
  const offline = useOffline()
  const setMe = useSetMe()
  const nameId = useId()
  const nameErrorId = useId()
  const offlineHintId = useId()
  const fileId = useId()
  const pictureLabelId = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(me.name)
  const [nameError, setNameError] = useState<NameError | null>(null)
  const [picture, setPicture] = useState<Picture>({ kind: 'keep' })
  const crop = useRef<SquareCrop | null>(null)
  const [photoError, setPhotoError] = useState(false)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  // State lags a fast double submit; the ref doesn't.
  const inFlight = useRef(false)
  const trimmed = name.trim()
  // Unsaved edits would be lost on the way to the password dialog, so the row waits until they are saved or dropped.
  const dirty = trimmed !== me.name || picture.kind !== 'keep'
  const passwordBlocked = dirty || offline || pending
  const passwordHintId = useId()

  // The photo's object URL and bitmap live as long as it is the chosen one.
  const newPhoto = picture.kind === 'new' ? picture : null
  useEffect(() => {
    if (!newPhoto) return
    return () => {
      URL.revokeObjectURL(newPhoto.src)
      newPhoto.bitmap.close()
    }
  }, [newPhoto])
  // The caller keeps the closed dialog mounted until the next opening; the photo (up to ~50 MB decoded) need not stay.
  // A photo still decoding when the dialog closed, or when another one was chosen, is dropped.
  const choosing = useRef(0)
  const showing = useRef(false)
  useEffect(() => {
    showing.current = open
    if (!open) setPicture({ kind: 'keep' })
    return () => {
      showing.current = false
    }
  }, [open])

  const onCrop = useCallback((next: SquareCrop) => (crop.current = next), [])

  const onOpenChange = (next: boolean) => {
    // Closing mid-request would leave the save running behind a closed dialog.
    if (!next && !pending) onClose()
  }

  const onOpenAutoFocus = useFocusOnOpen(nameRef)

  const choose = async (file: Blob) => {
    setPhotoError(false)
    const mine = ++choosing.current
    const bitmap = await decodeImage(file)
    if (mine !== choosing.current || !showing.current) {
      bitmap?.close()
      return
    }
    if (!bitmap) {
      setPhotoError(true)
      return
    }
    crop.current = null
    setPicture({
      kind: 'new',
      src: URL.createObjectURL(file),
      bitmap,
      size: { width: bitmap.width, height: bitmap.height },
    })
  }

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    // Cleared, so choosing the same file again still fires a change.
    e.target.value = ''
    if (file) void choose(file)
  }

  const onCamera = async () => {
    try {
      const { takeProfilePhoto } = await import('../../native/camera')
      const photo = await takeProfilePhoto()
      if (photo) await choose(photo)
    } catch {
      setPhotoError(true)
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (inFlight.current || offline) return
    if (trimmed === '') {
      setNameError(NAME_MISSING)
      nameRef.current?.focus()
      return
    }
    inFlight.current = true
    setPending(true)
    setFailed(false)
    let step: 'name' | 'picture' = 'name'
    try {
      if (trimmed !== me.name) {
        const user = await foodly.updateMe({ name: trimmed })
        // PATCH /users/me answers without isAdmin (Backend #602); the loaded one stays.
        setMe((current) => ({ ...user, isAdmin: current.isAdmin }))
      }
      step = 'picture'
      if (picture.kind === 'new') {
        if (!crop.current) throw new Error('no crop yet')
        const profilePicture = await foodly.setProfilePicture(await renderProfilePicture(picture.bitmap, crop.current))
        setMe((current) => ({ ...current, profilePicture }))
      } else if (picture.kind === 'remove' && me.profilePicture) {
        await foodly.deleteProfilePicture()
        setMe((current) => ({ ...current, profilePicture: null }))
      }
      inFlight.current = false
      setPending(false)
      onClose()
    } catch (error) {
      inFlight.current = false
      setPending(false)
      if (step === 'name' && error instanceof ApiError && error.status === 422) {
        setNameError(NAME_REJECTED)
        nameRef.current?.focus()
      } else setFailed(true)
    }
  }

  const shownPicture = picture.kind === 'keep' ? me.profilePicture : null
  const { initial } = profileName({ name: trimmed })

  const pickButton = isNative() ? (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="touch:h-10"
      disabled={pending}
      onClick={() => void onCamera()}
    >
      <ImagePlus aria-hidden />
      Foto wählen
    </Button>
  ) : (
    <>
      {/* eslint-disable-next-line no-restricted-syntax -- native file picker, @postxl/ui-components has no file input */}
      <input
        id={fileId}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="peer sr-only"
        disabled={pending}
        onChange={onFile}
      />
      {/* The input is the focus and disabled target: the label shows both for it. */}
      <Button
        asChild
        variant="outline"
        size="sm"
        className="cursor-pointer touch:h-10 peer-focus-visible:border-ring peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50 peer-disabled:pointer-events-none peer-disabled:opacity-50"
      >
        <label htmlFor={fileId}>
          <ImagePlus aria-hidden />
          Foto wählen
        </label>
      </Button>
    </>
  )

  const fields = (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={nameId}>Name</Label>
        <Input
          ref={nameRef}
          id={nameId}
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            if (e.target.value.trim() !== '') setNameError(null)
          }}
          onBlur={() => setNameError((current) => (trimmed === '' ? NAME_MISSING : current))}
          maxLength={PROFILE_NAME_MAX}
          autoComplete="name"
          disabled={pending}
          aria-invalid={nameError !== null || undefined}
          aria-describedby={nameError ? nameErrorId : undefined}
        />
        {nameError && (
          <p id={nameErrorId} className="text-sm text-destructive">
            {nameError}
          </p>
        )}
      </div>

      <div role="group" aria-labelledby={pictureLabelId} className="flex flex-col gap-2">
        <Label id={pictureLabelId}>Profilbild</Label>
        {picture.kind === 'new' ? (
          <AvatarCropper key={picture.src} src={picture.src} size={picture.size} disabled={pending} onChange={onCrop} />
        ) : (
          <Avatar aria-hidden className="size-20 self-center">
            <AvatarImage src={shownPicture ? userImageSrc(shownPicture) : undefined} alt="" />
            <AvatarFallback className="text-[30px] font-semibold">{initial}</AvatarFallback>
          </Avatar>
        )}
        <div className="flex flex-wrap justify-center gap-2">
          {pickButton}
          {/* A new photo is only dropped again; the current picture stays until „Bild entfernen“ in its own view. */}
          {picture.kind === 'new' ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="touch:h-10"
              disabled={pending}
              onClick={() => setPicture({ kind: 'keep' })}
            >
              <X aria-hidden />
              Auswahl verwerfen
            </Button>
          ) : (
            shownPicture && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="touch:h-10"
                disabled={pending}
                onClick={() => setPicture({ kind: 'remove' })}
              >
                <Trash2 aria-hidden />
                Bild entfernen
              </Button>
            )
          )}
        </div>
        {photoError && (
          <p role="alert" className="text-center text-sm text-destructive">
            {PHOTO_UNREADABLE}
          </p>
        )}
      </div>

      {onChangePassword && (
        <div className="flex flex-col items-start gap-1">
          {/* aria-disabled, not disabled: the focus stays put and the reason can be read. */}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-ml-2 gap-1.5 touch:h-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            aria-disabled={passwordBlocked || undefined}
            aria-describedby={dirty ? passwordHintId : undefined}
            onClick={() => {
              if (!passwordBlocked) onChangePassword()
            }}
          >
            <KeyRound aria-hidden className="size-4" />
            Passwort ändern…
          </Button>
          {dirty && (
            <p id={passwordHintId} className="text-sm text-muted-foreground">
              Erst speichern oder verwerfen
            </p>
          )}
        </div>
      )}

      {offline && (
        <p id={offlineHintId} className="text-sm text-muted-foreground">
          Speichern ist offline nicht möglich.
        </p>
      )}
      {failed && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{SAVE_FAILED}</AlertDescription>
        </Alert>
      )}
    </div>
  )

  // Button wraps the Close, not the other way round: the postxl Button doesn't forwardRef.
  const footer = (Close: typeof DialogClose | typeof SheetClose): ReactNode => (
    <>
      <Button asChild variant="outline">
        <Close disabled={pending}>Abbrechen</Close>
      </Button>
      {/* aria-disabled instead of disabled keeps the focus on the button while saving or offline. */}
      <Button
        type="submit"
        aria-disabled={pending || offline || undefined}
        aria-describedby={offline ? offlineHintId : undefined}
        className="gap-1.5 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      >
        {pending && <Loader2 aria-hidden className="size-4 animate-spin" />}
        Speichern
      </Button>
    </>
  )

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* No built-in ✕: it carries a native title tooltip; „Abbrechen“ and Escape close the dialog. */}
        <DialogContent
          showCloseButton={false}
          onOpenAutoFocus={onOpenAutoFocus}
          onCloseAutoFocus={onCloseAutoFocus}
          className="sm:max-w-md"
        >
          <form onSubmit={(e) => void submit(e)} className="flex min-h-0 flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{TITLE}</DialogTitle>
              <DialogDescription className="sr-only">{DESCRIPTION}</DialogDescription>
            </DialogHeader>
            {fields}
            <DialogFooter>{footer(DialogClose)}</DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    // While cropping, the picture and the zoom take the gestures.
    <BottomSheetRoot open={open} onOpenChange={onOpenChange} handleOnly={newPhoto !== null}>
      <BottomSheet
        scroll
        title={TITLE}
        description={DESCRIPTION}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
          {fields}
          <div className="flex justify-end gap-2">{footer(SheetClose)}</div>
        </form>
      </BottomSheet>
    </BottomSheetRoot>
  )
}
