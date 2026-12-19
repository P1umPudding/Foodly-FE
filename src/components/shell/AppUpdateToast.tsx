// The daily check for a new Android app version at start (#562), as APK or as web bundle (#794): a quiet toast that leads to the profile, no modal.
// useNavigate changes with every route here (BrowserRouter), so the effect reads it through a ref and runs once.
import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router'
import { toast } from '@postxl/ui-components'
import { announcesUpdate, autoCheckAppUpdate } from '../../hooks/useAppUpdate'

export function AppUpdateToast() {
  const navigate = useNavigate()
  const navigateRef = useRef(navigate)
  useEffect(() => {
    navigateRef.current = navigate
  }, [navigate])
  // No cleanup guard: autoCheckAppUpdate runs once per start, so a remount (StrictMode) would otherwise lose the toast.
  useEffect(() => {
    void autoCheckAppUpdate().then((result) => {
      if (!announcesUpdate(result)) return
      toast('Neue App-Version verfügbar', {
        id: 'app-shell-update',
        action: { label: 'Ansehen', onClick: () => void navigateRef.current('/profile') },
      })
    })
  }, [])
  return null
}
