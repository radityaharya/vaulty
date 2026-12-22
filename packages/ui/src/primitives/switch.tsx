import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import { cn } from "cn"

function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer relative inline-flex h-[22px] w-9 shrink-0 items-center rounded-full p-[3px] outline-none transition-colors duration-150 after:absolute after:-inset-x-1 after:-inset-y-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-checked:bg-primary dark:data-checked:bg-brand data-unchecked:bg-secondary data-unchecked:ring-1 data-unchecked:ring-input data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-4 rounded-full bg-card transition-transform duration-150 data-checked:translate-x-3.5 data-checked:bg-brand dark:data-checked:bg-brand-foreground data-unchecked:translate-x-0 dark:data-unchecked:bg-muted-foreground"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
