import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"
import { cn } from "cn"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "field-focus h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-[13.5px] text-foreground outline-none transition-[border-color,box-shadow] duration-120 placeholder:text-muted-foreground focus:border-foreground focus:shadow-[0_0_0_3px_var(--ring-halo)] disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive-text",
        className
      )}
      {...props}
    />
  )
}

export { Input }
