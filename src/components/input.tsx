import * as React from "react"

import { cn } from "../lib/utils"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "border-control file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground flex h-9 w-full min-w-0 rounded-md border bg-transparent px-3 py-1 text-base shadow-xs transition-[color,box-shadow] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground [&[readonly]]:bg-muted md:text-sm",
        "focus-visible:border-primary focus-visible:ring-ring/50 focus-visible:ring-[3px]",
        // Focused and invalid, the red border stays: the ring turns solid red, so focus still shows at 3:1.
        "aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive-foreground aria-invalid:focus-visible:ring-destructive-foreground dark:aria-invalid:focus-visible:ring-destructive-foreground",
        className
      )}
      {...props}
    />
  )
}

export { Input }
