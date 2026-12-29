import * as React from "react";
import { ContextMenu as C } from "radix-ui";
import { cn } from "@/lib/utils";

/** Right-click menu; looks the same as the dropdown menu. */
export const ContextMenu = C.Root;
export const ContextMenuTrigger = C.Trigger;

export function ContextMenuContent({ className, ...props }: React.ComponentProps<typeof C.Content>) {
  return (
    <C.Portal>
      <C.Content
        className={cn(
          "z-50 min-w-52 overflow-hidden rounded-md border border-border bg-surface p-1 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.18)] animate-pop",
          className,
        )}
        {...props}
      />
    </C.Portal>
  );
}

/** Text on the left, icon on the right. */
export function ContextMenuItem({ className, icon, children, ...props }: React.ComponentProps<typeof C.Item> & { icon?: React.ReactNode }) {
  return (
    <C.Item
      className={cn(
        "flex cursor-default select-none items-center justify-between gap-6 rounded-sm px-2 py-1.5 text-[13px] outline-none transition-colors data-[disabled]:opacity-45 data-[highlighted]:bg-hover [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground",
        className,
      )}
      {...props}
    >
      {children}
      {icon}
    </C.Item>
  );
}

export function ContextMenuSeparator({ className, ...props }: React.ComponentProps<typeof C.Separator>) {
  return <C.Separator className={cn("-mx-1 my-1 h-px bg-border", className)} {...props} />;
}
