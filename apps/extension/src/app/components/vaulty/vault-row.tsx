import type { ComponentProps, ReactNode } from "react"
import { cn } from "@vaulty/ui/lib/utils"

interface VaultRowProps extends Omit<ComponentProps<"div">, "title"> {
  tile: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  badge?: ReactNode        // <Badge variant="weak">Weak</Badge>
  trailing?: ReactNode     // e.g. inline OTP code
  actions?: ReactNode      // quick copy buttons, revealed on hover/focus
  selected?: boolean       // quiet fill + ring; lime stays for the matching login
}

export function VaultRow({ tile, title, subtitle, badge, trailing, actions, selected, className, ...props }: VaultRowProps) {
  return (
    <div
      {...props}
      className={cn(
        "group flex cursor-default items-center gap-[11px] rounded-lg px-2",
        selected ? "bg-muted shadow-[inset_0_0_0_1.5px_var(--foreground)]" : "hover:bg-accent",
        className
      )}
    >
      {tile}
      <div className="min-w-0 flex-1">
        <div data-testid="row-name" className="truncate text-[13.5px] font-semibold">{title}</div>
        {subtitle && <div className={"truncate text-xs text-muted-foreground"}>{subtitle}</div>}
      </div>
      {actions && <div className="flex gap-0.5">{actions}</div>}
      {trailing}
      {badge}
    </div>
  )
}
