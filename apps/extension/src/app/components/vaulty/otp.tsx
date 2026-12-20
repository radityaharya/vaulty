import { useEffect, useState } from "react"
import { cn } from "@vaulty/ui/lib/utils"

/** Seconds left in the current TOTP window. Re-renders once per second. */
export function useTotpRemaining(period = 30) {
  const calc = () => period - (Math.floor(Date.now() / 1000) % period)
  const [left, setLeft] = useState(calc)
  useEffect(() => {
    const id = setInterval(() => setLeft(calc()), 1000)
    return () => clearInterval(id)
  }, [period])
  return left
}

interface OtpRingProps { remaining: number; period?: number; size?: number; className?: string; showSeconds?: boolean }

/** Countdown ring. Turns destructive in the last 5 seconds. Reduced motion: the ring steps, it never animates. */
export function OtpRing({ remaining, period = 30, size = 22, className, showSeconds }: OtpRingProps) {
  const r = 6, c = 2 * Math.PI * r
  const urgent = remaining <= 5
  return (
    <span className={cn("relative inline-flex shrink-0", urgent ? "text-destructive-text" : "text-foreground", className)} style={{ width: size, height: size }}>
      <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden>
        <circle cx="8" cy="8" r={r} fill="none" stroke="currentColor" strokeOpacity={0.18} strokeWidth={2.2} />
        <circle cx="8" cy="8" r={r} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round"
          strokeDasharray={`${(remaining / period) * c} ${c}`} transform="rotate(-90 8 8)" />
      </svg>
      {showSeconds && <b className="absolute inset-0 flex items-center justify-center font-mono text-[11px]">{remaining}</b>}
      <span className="sr-only">{remaining} seconds left</span>
    </span>
  )
}

/** "726 548": always mono, split in the middle for reading aloud. */
export function OtpCode({ code, className }: { code: string; className?: string }) {
  const mid = Math.ceil(code.length / 2)
  return <span className={cn("font-mono font-semibold tracking-[0.06em]", className)}>{code.slice(0, mid)} {code.slice(mid)}</span>
}
