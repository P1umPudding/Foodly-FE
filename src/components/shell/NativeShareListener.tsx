// „Teilen an Foodly“ (#645) in the Android app: a shared link goes the same way as in the web app (/share), a shared
// photo straight into „Rezept aus Foto“. Mounted only while signed in (RequireAuth): a share from a cold start waits in
// the plugin until after the sign-in. A draft at risk asks first (leave guard); declined, the share is dropped.
import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { toast } from '@postxl/ui-components'
import { guardLeave } from '../../editor/leaveGuard'
import { handOverPhoto } from '../../editor/photoHandoff'
import { sharedPhotoState } from '../../editor/sharedPhoto'
import { onShare } from '../../native/shareTarget'

export function NativeShareListener() {
  const navigate = useNavigate()
  useEffect(() => {
    return onShare((item) => {
      if (item.kind === 'error') {
        toast.error(
          item.reason === 'too-large'
            ? 'Das Foto ist zu groß (höchstens 20 MB).'
            : 'Das geteilte Foto ließ sich nicht öffnen.',
        )
        return
      }
      const go =
        item.kind === 'text'
          ? () => void navigate(`/share?${new URLSearchParams({ text: item.text }).toString()}`)
          : () => void navigate('/recipes/new/photo', { state: sharedPhotoState(handOverPhoto(item.photo)) })
      if (!guardLeave(go)) go()
    })
  }, [navigate])
  return null
}
