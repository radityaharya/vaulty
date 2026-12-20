import type { ReactNode } from "react"
import { Check, Copy, Eye, EyeOff } from "lucide-react"
import { useState } from "react"
import { cn } from "@vaulty/ui/lib/utils"

/** Card holding stacked fields, divided by hairlines. Radius xl (16); rows sit flush inside. */
export function FieldGroup({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("rounded-xl border border-border bg-card [&>*+*]:border-t [&>*+*]:border-border/60", className)}>{children}</div>
}

interface FieldRowProps {
  label: string
  value?: ReactNode
  /** Extra content beside the label, e.g. a strength meter. */
  aside?: ReactNode
  /** Masked secret: shows dots until revealed, mono font. */
  secret?: string
  mono?: boolean
  multiline?: boolean
  onCopy?: () => void | Promise<unknown>
  leading?: ReactNode
  trailing?: ReactNode
}

export function FieldRow({ label, value, aside, secret, mono, multiline, onCopy, leading, trailing }: FieldRowProps) {
  const [shown, setShown] = useState(false)
  const [copied, setCopied] = useState(false)
  const copy = async () => { await onCopy?.(); setCopied(true); setTimeout(() => setCopied(false), 1500) }
  const name = label || "value"
  return (
    <div className={cn("flex min-h-[54px] items-center gap-1 py-[9px] pl-3.5 pr-2 first:rounded-t-xl last:rounded-b-xl", copied && "bg-brand/20")}>
      {leading && <span className="mr-2">{leading}</span>}
      <div className="min-w-0 flex-1">
        {(label || aside) && <div className="flex items-center gap-2 text-[11.5px] font-medium text-muted-foreground">{label}{aside}</div>}
        <div data-testid="field-value" className={cn("mt-0.5 text-[13.5px]", multiline ? "whitespace-pre-wrap break-words" : "truncate", secret && shown && "whitespace-pre-wrap break-all", (mono || secret) && "font-mono", secret && !shown && "tracking-[0.14em]")}>
          {secret ? (shown ? secret : "•".repeat(12)) : value}
        </div>
      </div>
      {trailing}
      {secret && (
        <button type="button" className="inline-flex size-8 shrink-0 items-center justify-center rounded-sm hover:bg-accent" aria-label={`${shown ? "Hide" : "Show"} ${name}`} aria-pressed={shown} onClick={() => setShown(!shown)}>
          {shown ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
        </button>
      )}
      {onCopy && (
        <button type="button" onClick={() => void copy()} aria-label={`Copy ${name}`}
          className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-sm", copied ? "bg-primary text-brand-on-primary" : "hover:bg-accent")}>
          {copied ? <Check className="size-3.5" strokeWidth={2.5} /> : <Copy className="size-3.5" />}
        </button>
      )}
    </div>
  )
}
