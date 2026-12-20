import type { ComponentProps, ReactNode } from "react"
import { cn } from "@vaulty/ui/lib/utils"

interface VaultRowProps extends Omit<ComponentProps<"div">, "title"> {
  tile: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  badge?: ReactNode        // <Badge variant="weak">Weak</Badge>
  trailing?: ReactNode     // e.g. inline OTP code
  actions?: ReactNode      // quick copy buttons, revealed on hover/focus
  selected?: boolean       // lime fill + ink ring (never lime alone: WCAG 1.4.11)
}

export function VaultRow({ tile, title, subtitle, badge, trailing, actions, selected, className, ...props }: VaultRowProps) {
  return (
    <div
      {...props}
      className={cn(
        "group flex cursor-default items-center gap-[11px] rounded-lg px-2 transition-colors",
        selected ? "bg-brand text-brand-foreground shadow-[inset_0_0_0_1.5px_var(--brand-foreground)]" : "hover:bg-accent",
        className
      )}
    >
      {tile}
      <div className="min-w-0 flex-1">
        <div data-testid="row-name" className="truncate text-[13.5px] font-semibold">{title}</div>
        {subtitle && <div className={cn("truncate text-xs", selected ? "text-[#2E3A10]" : "text-muted-foreground")}>{subtitle}</div>}
      </div>
      {actions && <div className="hidden gap-0.5 group-hover:flex group-focus-within:flex">{actions}</div>}
      {trailing}
      {badge}
    </div>
  )
}
