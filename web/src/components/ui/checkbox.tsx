import * as React from "react";
import { Checkbox as C } from "radix-ui";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

/** Same look as the checkboxes in menus. The clickable area is a little larger than the box. */
export function Checkbox({ className, ...props }: React.ComponentProps<typeof C.Root>) {
  return (
    <C.Root
      className={cn(
        "relative flex size-4 shrink-0 items-center justify-center rounded-sm border border-border-strong bg-surface transition-colors after:absolute after:-inset-2 hover:border-foreground/40 disabled:pointer-events-none disabled:opacity-45",
        className,
      )}
      {...props}
    >
      <C.Indicator>
        <Check className="size-3 text-foreground" strokeWidth={3} />
      </C.Indicator>
    </C.Root>
  );
}
