import { cn } from "@vaulty/ui/lib/utils"

export type Strength = 0 | 1 | 2 | 3 | 4 // 0 none, 1 weak, 2 fair, 3 strong, 4 excellent

const LABEL = ["", "Weak", "Fair", "Strong", "Excellent"] as const
const COLOR = ["bg-secondary", "bg-destructive-text", "bg-[#B7791F]", "bg-success", "bg-success"] as const
const TEXT = ["", "text-destructive-text", "text-muted-foreground", "text-success", "text-success"] as const

/** Compact 4-segment meter. The word is always shown, so colour is never the only signal. */
export function StrengthMeter({ value, className }: { value: Strength; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-[3px]", className)}>
      {[1, 2, 3, 4].map((i) => (
        <i key={i} className={cn("h-[3px] w-3 rounded-full", i <= value ? COLOR[value] : "bg-secondary")} />
      ))}
      {value > 0 && <b className={cn("ml-1 text-[10.5px] font-semibold", TEXT[value])}>{LABEL[value]}</b>}
    </span>
  )
}
