import { FlaskConical } from 'lucide-react'
import { isStubbed, type StubFeature } from '../api/stubs'

// Marks a feature that runs on a REST-mode stub (ADR 0003 §4). Renders nothing
// once the backend serves the feature, or with VITE_MOCK=1.
const TEXT: Partial<Record<StubFeature, string>> = {
  ratings: 'Demo: nur in diesem Browser gespeichert',
  myNotes: 'Demo: nur in diesem Browser gespeichert, noch nicht synchronisiert',
  comments: 'Kommentare sind noch nur auf diesem Gerät gespeichert',
  myUnits: 'Nur aus Rezepten, die du auf diesem Gerät geöffnet hast, noch nicht synchronisiert',
  nutrition: 'Demo: nur in diesem Browser gespeichert',
  recognizeRecipe: 'Texterkennung kommt mit dem Backend – bitte selbst ausfüllen',
}

export function DemoHint({ feature }: { feature: StubFeature }) {
  if (!isStubbed(feature)) return null
  return (
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden />
      {TEXT[feature] ?? 'Demo: wird noch nicht gespeichert'}
    </p>
  )
}
