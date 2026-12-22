import { Select as SelectPrimitive } from "@base-ui/react/select"
import { cn } from "cn"
import { CheckIcon, ChevronDownIcon } from "lucide-react"

interface SelectProps<T extends string | number> {
  id?: string
  "aria-label"?: string
  value: T
  options: readonly (readonly [T, string])[]
  onChange: (value: T) => void
  size?: "sm" | "default"
  className?: string
}

/** Pick one from a short list. */
function Select<T extends string | number>({ id, "aria-label": label, value, options, onChange, size = "default", className }: SelectProps<T>) {
  return (
    <SelectPrimitive.Root items={options.map(([value, label]) => ({ value, label }))} value={value} onValueChange={(v) => { if (v !== null) onChange(v as T) }}>
      <SelectPrimitive.Trigger
        id={id}
        aria-label={label}
        data-slot="select-trigger"
        className={cn(
          "flex min-w-0 items-center justify-between gap-1.5 border border-input bg-card text-left text-sm text-foreground outline-none transition-[border-color,box-shadow] duration-150 hover:bg-accent focus-visible:border-foreground focus-visible:shadow-[0_0_0_3px_var(--ring-halo)] data-popup-open:border-foreground",
          size === "sm" ? "h-8 rounded-sm pl-2.5 pr-2" : "h-10 rounded-lg pl-3 pr-2.5",
          className
        )}
      >
        <SelectPrimitive.Value className="truncate" />
        <SelectPrimitive.Icon render={<ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />} />
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Positioner className="isolate z-50 outline-none" align="end" sideOffset={4} alignItemWithTrigger={false}>
          <SelectPrimitive.Popup
            data-slot="select-content"
            className="max-h-(--available-height) min-w-(--anchor-width) max-w-72 origin-(--transform-origin) overflow-y-auto rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-float outline-none duration-150 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-98 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-98"
          >
            <SelectPrimitive.List>
              {options.map(([v, text]) => (
                <SelectPrimitive.Item key={v} value={v} className="flex h-[34px] cursor-default items-center justify-between gap-3 rounded-md px-2.5 text-sm font-medium outline-none select-none data-highlighted:bg-accent">
                  <SelectPrimitive.ItemText className="truncate">{text}</SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator><CheckIcon className="size-3.5" /></SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.List>
          </SelectPrimitive.Popup>
        </SelectPrimitive.Positioner>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  )
}

export { Select }
