import * as React from "react"
import { cn } from "cn"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full rounded-lg border border-input bg-card px-3 py-2.5 text-[13.5px] transition-[border-color,box-shadow] duration-120 outline-none placeholder:text-muted-foreground focus:border-foreground focus:shadow-[0_0_0_3px_var(--ring-halo)] disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive-text",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
