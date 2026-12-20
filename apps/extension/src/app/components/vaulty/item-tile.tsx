import { CreditCard, FileText, IdCard, KeyRound, SquareTerminal } from "lucide-react"
import { cn } from "@vaulty/ui/lib/utils"

export type ItemType = "login" | "card" | "note" | "identity" | "passkey" | "ssh"

const TINTS = [
  "bg-[#FFD7B8] text-[#7A3410]",
  "bg-[#E4DEFA] text-[#3D2C8D]",
  "bg-[#D6EEF0] text-[#0E5A63]",
  "bg-[#FCE7F3] text-[#8A1F5A]",
  "bg-[#FFE8C7] text-[#7A4A0A]",
  "bg-[#DDF5C4] text-[#2E5310]",
]
// Login monograms vary shape as well as tint, so a list never looks like a grid of identical squares.
const SHAPES = ["rounded-md", "rounded-full", "rounded-[10px_10px_10px_3px]"]

function hash(s: string) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

const SIZES = { sm: "size-7 text-xs [&_svg]:size-3.5", md: "size-9 text-[15px] [&_svg]:size-4", lg: "size-13 rounded-[15px] text-2xl [&_svg]:size-5" }

interface ItemTileProps {
  type: ItemType
  name: string
  size?: keyof typeof SIZES
  /** Dark ink tile with lime letter: used for the item matching the current site and in detail headers. */
  emphasis?: boolean
  className?: string
}

export function ItemTile({ type, name, size = "md", emphasis, className }: ItemTileProps) {
  const base = cn("flex shrink-0 items-center justify-center font-display font-bold", SIZES[size])
  const h = hash(name)

  if (type === "login") {
    const look = emphasis ? "bg-tile text-brand rounded-md" : cn(TINTS[h % TINTS.length], SHAPES[h % SHAPES.length])
    return <span aria-hidden className={cn(base, look, size === "lg" && "rounded-[15px]", className)}>{name.trim()[0]?.toUpperCase()}</span>
  }
  const map = {
    card: { cls: "bg-tile text-[#F5F3EE] rounded-md", icon: <CreditCard /> },
    note: { cls: "bg-[#D6EEF0] text-[#0E5A63] rounded-md", icon: <FileText /> },
    identity: { cls: "bg-[#FCE7F3] text-[#8A1F5A] rounded-md", icon: <IdCard /> },
    passkey: { cls: "bg-brand text-brand-foreground rounded-md", icon: <KeyRound /> },
    ssh: { cls: "bg-[#FFE8C7] text-[#7A4A0A] rounded-md", icon: <SquareTerminal /> },
  }[type]
  return <span aria-hidden className={cn(base, map.cls, className)}>{map.icon}</span>
}
