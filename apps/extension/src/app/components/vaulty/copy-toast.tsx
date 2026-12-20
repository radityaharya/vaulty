import { Check } from "lucide-react"
import { toast } from "sonner"

/**
 * "Password copied · Clipboard clears in 30s". Stays up for a few seconds; the bar shows how long is left.
 * Always ink, in both themes (it floats over content).
 */
const SHOWN_MS = 3500

export function showCopyToast(what: string, clearAfter = 30, onClearNow?: () => void) {
  toast.custom(
    (id) => (
      <div className="relative flex w-[min(376px,calc(100vw-24px))] items-center gap-2.5 overflow-hidden rounded-[14px] bg-[#16140F] py-[9px] pl-[11px] pr-[9px] text-[#F5F3EE] shadow-float">
        <span className="flex size-6 items-center justify-center rounded-[8px] bg-brand text-[#16140F]"><Check className="size-3.5" strokeWidth={2.5} /></span>
        <div className="flex-1">
          <div className="text-[13px] font-semibold">{what} copied</div>
          <div className="text-[11.5px] text-[#B9B4A7]">Clipboard clears in {clearAfter}s</div>
        </div>
        <button className="h-8 rounded-sm bg-[#2E2B23] px-[11px] text-[12.5px] font-semibold" onClick={() => { onClearNow?.(); toast.dismiss(id) }}>Clear now</button>
        <span aria-hidden className="absolute bottom-0 left-0 h-[3px] w-full origin-left bg-brand motion-safe:animate-[vaulty-drain_linear_forwards]" style={{ animationDuration: `${SHOWN_MS}ms` }} />
      </div>
    ),
    { duration: SHOWN_MS }
  )
}

