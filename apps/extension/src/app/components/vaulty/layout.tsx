import type { ReactNode } from "react"
import { KeyRound, Lock, Settings2, Shield, Vault, WandSparkles } from "lucide-react"
import { cn } from "@vaulty/ui/lib/utils"

export type Section = "vault" | "generate" | "health" | "settings"

/** Fixed popup frame. Chrome caps popups at 800×600; we use 400×600 single, 760×600 two-pane. */
export function PopupShell({ twoPane, children }: { twoPane?: boolean; children: ReactNode }) {
  return <div className={cn("relative flex h-[600px] overflow-hidden bg-background text-foreground", twoPane ? "w-[760px]" : "w-[400px] flex-col")}>{children}</div>
}

const NAV = [
  { id: "vault", label: "Vault", icon: Vault },
  { id: "generate", label: "Generate", icon: WandSparkles },
  { id: "health", label: "Health", icon: Shield },
  { id: "settings", label: "Settings", icon: Settings2 },
] as const

/** Single-pane bottom navigation. */
export function BottomNav({ active, healthIssues = 0, onNavigate }: { active: Section; healthIssues?: number; onNavigate: (s: Section) => void }) {
  return (
    <nav aria-label="Sections" className="flex h-14 shrink-0 items-center justify-around border-t border-border">
      {NAV.map(({ id, label, icon: Icon }) => (
        <button key={id} onClick={() => onNavigate(id)} aria-current={active === id ? "page" : undefined}
          className={cn("relative flex min-w-16 flex-col items-center gap-[3px] text-[10.5px]", active === id ? "font-semibold" : "font-medium text-muted-foreground hover:text-foreground")}>
          <Icon className="size-[18px]" strokeWidth={1.75} />{label}
          {id === "health" && healthIssues > 0 && (
            <span className="absolute -top-0.5 right-3.5 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-destructive px-[3px] text-[9.5px] font-bold text-white">{healthIssues > 99 ? "99+" : healthIssues}</span>
          )}
        </button>
      ))}
    </nav>
  )
}

/** Two-pane left rail: dark in both themes, lime logo, lime active marker. */
export function Rail({ active, healthIssues = 0, onNavigate, onLock }: { active: Section; healthIssues?: number; onNavigate: (s: Section) => void; onLock: () => void }) {
  return (
    <nav aria-label="Sections" className="flex w-14 shrink-0 flex-col items-center gap-1.5 bg-[#16140F] pb-3 pt-3.5 dark:bg-[#0A0908]">
      <span aria-hidden className="mb-3.5 flex size-8 items-center justify-center rounded-md bg-brand text-[#16140F]"><KeyRound className="size-4" /></span>
      {NAV.slice(0, 3).map(({ id, label, icon: Icon }) => (
        <button key={id} aria-label={label} aria-current={active === id ? "page" : undefined} onClick={() => onNavigate(id)}
          className={cn("relative flex size-10 items-center justify-center rounded-[11px]", active === id ? "bg-[#2E2B23] text-[#F5F3EE]" : "text-[#A9A496] hover:bg-[#2A2720]")}>
          <Icon className="size-[18px]" />
          {active === id && <span aria-hidden className="absolute -left-2 top-3 h-4 w-[3px] rounded-full bg-brand" />}
          {id === "health" && healthIssues > 0 && <span className="absolute right-1 top-1 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-destructive text-[9.5px] font-bold text-white">{healthIssues > 99 ? "99+" : healthIssues}</span>}
        </button>
      ))}
      <span className="flex-1" />
      <button aria-label="Settings" onClick={() => onNavigate("settings")} className="flex size-10 items-center justify-center rounded-[11px] text-[#A9A496] hover:bg-[#2A2720]"><Settings2 className="size-[18px]" /></button>
      <button aria-label="Lock vault" onClick={onLock} className="flex size-10 items-center justify-center rounded-[11px] text-[#A9A496] hover:bg-[#2A2720]"><Lock className="size-[17px]" /></button>
    </nav>
  )
}

/** In-page prompt card (OTP, passkey, save login). Mount inside a closed shadow root at top-right. */
export function PromptShell({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section role="dialog" className={cn("fixed right-3 top-3 z-[2147483647] w-[336px] rounded-2xl bg-background p-3 text-foreground shadow-float ring-1 ring-border", className)}>
      {children}
    </section>
  )
}
