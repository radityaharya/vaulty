import { ArrowRight, Copy, Globe, Star } from "lucide-react"
import { ItemTile } from "./item-tile"
import { OtpCode, OtpRing } from "./otp"

interface SiteMatchCardProps {
  host: string
  matches: number
  name: string
  username: string
  favorite?: boolean
  icon?: string
  totp?: string
  remaining?: number
  onOpen: () => void
  onFill: () => void
  onCopyPassword: () => void
  onCopyCode?: () => void
}

/** The lime card at the top of the popup: "the thing you came for". One per screen. */
export function SiteMatchCard({ host, matches, name, username, favorite, icon, totp, remaining = 0, onOpen, onFill, onCopyPassword, onCopyCode }: SiteMatchCardProps) {
  return (
    <section aria-label="Matching login" className="shrink-0 rounded-xl bg-brand p-3 text-brand-foreground">
      <div className="mb-2.5 flex items-center justify-between text-xs font-semibold">
        <span className="flex items-center gap-1.5"><Globe className="size-3.5" />On {host}</span>
        <span className="font-medium text-brand-foreground-muted">{matches} match{matches === 1 ? "" : "es"}</span>
      </div>
      <div className="flex items-center gap-[11px]">
        <ItemTile type="login" name={name} icon={icon} emphasis className="size-10 text-lg" />
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
          <div className="flex items-center gap-1.5 text-base font-semibold">{name}{favorite && <Star className="size-3 fill-current" aria-label="Favorite" />}</div>
          <div className="truncate text-xs text-brand-foreground-muted">{username}</div>
        </button>
        <button onClick={onFill} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-brand-foreground px-3.5 text-sm font-semibold text-night-foreground">
          Fill<ArrowRight className="size-3 text-brand" />
        </button>
      </div>
      <div className="mt-2.5 flex gap-1.5">
        <button onClick={onCopyPassword} className="inline-flex h-[34px] flex-1 items-center justify-center gap-1.5 rounded-md bg-brand-foreground/10 text-xs font-medium">
          <Copy className="size-3.5" />Password
        </button>
        {totp && (
          <button onClick={onCopyCode} aria-label={`Copy one-time code, ${remaining} seconds left`} className="inline-flex h-[34px] flex-[1.25] items-center justify-center gap-2 rounded-md bg-brand-foreground/10">
            <OtpRing remaining={remaining} size={16} className="!text-brand-foreground" />
            <OtpCode code={totp} className="text-sm" />
          </button>
        )}
      </div>
    </section>
  )
}
