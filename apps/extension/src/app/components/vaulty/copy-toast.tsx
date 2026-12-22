import { Check } from "lucide-react"
import { toast } from "sonner"
import { showToast } from "../toast"

/** "Password copied · Clipboard clears in 30s". Always ink, in both themes (it floats over content). */
export function showCopyToast(what: string, clearAfter = 30, onClearNow?: () => void) {
  showToast((id) => (
    <div role="status" className="flex w-full items-center gap-2.5 rounded-xl bg-night py-[9px] pl-[11px] pr-[9px] text-night-foreground shadow-float">
      <span className="flex size-6 items-center justify-center rounded-sm bg-brand text-brand-foreground"><Check className="size-3.5" strokeWidth={2.5} /></span>
      <div className="flex-1">
        <div className="text-sm font-semibold">{what} copied</div>
        <div className="text-xs text-night-muted">Clipboard clears in {clearAfter}s</div>
      </div>
      <button type="button" className="h-8 rounded-sm bg-night-raised px-[11px] text-sm font-semibold" onClick={() => { onClearNow?.(); toast.dismiss(id) }}>Clear now</button>
    </div>
  ))
}
