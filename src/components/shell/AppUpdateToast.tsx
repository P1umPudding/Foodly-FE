// The daily check for a new Android app version at start (#562): a quiet toast that leads to the profile, no modal.
import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { toast } from '@postxl/ui-components'
import { autoCheckAppUpdate } from '../../hooks/useAppUpdate'

export function AppUpdateToast() {
  const navigate = useNavigate()
  useEffect(() => {
    let active = true
    void autoCheckAppUpdate().then((result) => {
      if (!active || result?.status !== 'available') return
      toast('Neue App-Version verfügbar', {
        id: 'app-shell-update',
        action: { label: 'Ansehen', onClick: () => void navigate('/profile') },
      })
    })
    return () => {
      active = false
    }
  }, [navigate])
  return null
}
