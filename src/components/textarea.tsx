import * as React from "react"

import { cn } from "../lib/utils"

/** A multi-line text field, styled as `Input`, that grows with its text to 16rem, then scrolls. */
function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "border-control placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground flex field-sizing-content min-h-16 max-h-64 overflow-y-auto w-full min-w-0 rounded-md border bg-transparent px-3 py-2 text-base shadow-xs transition-[color,box-shadow] outline-none disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground [&[readonly]]:bg-muted md:text-sm",
        "focus-visible:border-primary focus-visible:ring-ring/50 focus-visible:ring-[3px]",
        // Focused and invalid, the red border stays: the ring turns solid red, so focus still shows at 3:1.
        "aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive-foreground aria-invalid:focus-visible:ring-destructive-foreground dark:aria-invalid:focus-visible:ring-destructive-foreground",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
