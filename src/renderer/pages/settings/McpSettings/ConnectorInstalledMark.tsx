import { Check } from 'lucide-react'

export function ConnectorInstalledMark({ label }: { label: string }) {
  return (
    <span className="inline-flex size-7 items-center justify-center rounded-md" role="img" aria-label={label}>
      <Check size={14} className="text-success" />
    </span>
  )
}
