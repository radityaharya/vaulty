import { CreditCard, FileText, Globe, IdCard, KeyRound, SquareTerminal } from "lucide-react"
import { cn } from "@vaulty/ui/lib/utils"
import { monogram } from "../../lib/monogram"

export type ItemType = "login" | "card" | "note" | "identity" | "passkey" | "ssh"

const NEUTRAL = "bg-secondary text-foreground rounded-md"

const SIZES = { sm: "size-7 text-xs [&_svg]:size-3.5", md: "size-9 text-base [&_svg]:size-4", lg: "size-13 rounded-xl text-2xl [&_svg]:size-5" }

interface ItemTileProps {
  type: ItemType
  name: string
  size?: keyof typeof SIZES
  /** Dark ink tile with lime letter: used for the item matching the current site and in detail headers. */
  emphasis?: boolean
  /** The website's own icon, as a data URL. Replaces the letter. */
  icon?: string
  className?: string
}

export function ItemTile({ type, name, size = "md", emphasis, icon, className }: ItemTileProps) {
  const base = cn("flex shrink-0 items-center justify-center font-display font-bold", SIZES[size])

  if (type === "login" && icon) {
    return (
      <span aria-hidden className={cn(base, "rounded-md border border-border bg-icon-plate", size === "lg" && "rounded-xl", className)}>
        <img src={icon} alt="" draggable={false} className="size-[68%] object-contain" />
      </span>
    )
  }
  if (type === "login") {
    const look = emphasis ? "bg-tile text-brand rounded-md" : NEUTRAL
    return <span aria-hidden className={cn(base, look, size === "lg" && "rounded-xl", className)}>{monogram(name) ?? <Globe />}</span>
  }
  const map = {
    card: { cls: NEUTRAL, icon: <CreditCard /> },
    note: { cls: NEUTRAL, icon: <FileText /> },
    identity: { cls: NEUTRAL, icon: <IdCard /> },
    passkey: { cls: "bg-brand text-brand-foreground rounded-md", icon: <KeyRound /> },
    ssh: { cls: NEUTRAL, icon: <SquareTerminal /> },
  }[type]
  return <span aria-hidden className={cn(base, map.cls, className)}>{map.icon}</span>
}
