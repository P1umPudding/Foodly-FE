// A value shown once to be passed on (temporary password, invite link), with „Kopieren“ beside it.
import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { Button } from '@postxl/ui-components'

export function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null)
  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error('no clipboard')
      await navigator.clipboard.writeText(value)
      setCopied('yes')
    } catch {
      setCopied('failed')
    }
  }
  return (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 rounded-md bg-muted px-2.5 py-2 font-mono text-sm break-all select-all">
        {value}
      </code>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="shrink-0 gap-1.5 touch:h-10"
        aria-label={`${label} kopieren`}
        onClick={() => void copy()}
      >
        {copied === 'yes' ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
        {copied === 'yes' ? 'Kopiert' : 'Kopieren'}
      </Button>
      <span role="status" className="sr-only">
        {copied === 'yes' ? 'Kopiert' : copied === 'failed' ? 'Kopieren hat nicht geklappt' : ''}
      </span>
    </div>
  )
}
