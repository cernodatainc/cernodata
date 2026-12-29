import * as React from "react";
import { DropdownMenu as D } from "radix-ui";
import { Check, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export const DropdownMenu = D.Root;
export const DropdownMenuTrigger = D.Trigger;

export function DropdownMenuContent({ className, sideOffset = 6, ...props }: React.ComponentProps<typeof D.Content>) {
  return (
    <D.Portal>
      <D.Content
        sideOffset={sideOffset}
        className={cn(
          "z-50 min-w-44 overflow-hidden rounded-md border border-border bg-surface p-1 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.18)] animate-pop",
          className,
        )}
        {...props}
      />
    </D.Portal>
  );
}

export function DropdownMenuItem({ className, ...props }: React.ComponentProps<typeof D.Item>) {
  return (
    <D.Item
      className={cn(
        "flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-[13px] outline-none transition-colors data-[disabled]:opacity-45 data-[highlighted]:bg-hover [&_svg]:size-4 [&_svg]:text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

export function DropdownMenuCheckItem({
  className,
  checked,
  children,
  ...props
}: React.ComponentProps<typeof D.Item> & { checked?: boolean }) {
  return (
    <DropdownMenuItem className={cn("justify-between", className)} {...props}>
      <span className="flex items-center gap-2">{children}</span>
      {checked ? <Check className="!text-foreground" /> : null}
    </DropdownMenuItem>
  );
}

/** Item with a visible checkbox. The menu stays open, so several can be changed in a row. */
export function DropdownMenuCheckboxItem({ className, children, ...props }: Omit<React.ComponentProps<typeof D.CheckboxItem>, "onSelect">) {
  return (
    <D.CheckboxItem
      className={cn(
        "flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-[13px] outline-none transition-colors data-[disabled]:opacity-45 data-[highlighted]:bg-hover",
        className,
      )}
      {...props}
      onSelect={(e) => e.preventDefault()}
    >
      <span className="flex size-4 shrink-0 items-center justify-center rounded-sm border border-border-strong bg-surface">
        <D.ItemIndicator>
          <Check className="size-3 text-foreground" strokeWidth={3} />
        </D.ItemIndicator>
      </span>
      {children}
    </D.CheckboxItem>
  );
}

export const DropdownMenuRadioGroup = D.RadioGroup;

/** One-of-many choice: a tick on the left and bold text mark the current one. */
export function DropdownMenuRadioItem({ className, children, ...props }: React.ComponentProps<typeof D.RadioItem>) {
  return (
    <D.RadioItem
      className={cn(
        "flex cursor-default select-none items-center gap-2.5 rounded-sm py-2 pl-2.5 pr-4 text-[13px] outline-none transition-colors data-[highlighted]:bg-hover data-[state=checked]:font-semibold",
        className,
      )}
      {...props}
    >
      <span className="flex size-4 shrink-0 items-center justify-center">
        <D.ItemIndicator>
          <Check className="size-4" />
        </D.ItemIndicator>
      </span>
      {children}
    </D.RadioItem>
  );
}

export function DropdownMenuLabel({ className, ...props }: React.ComponentProps<typeof D.Label>) {
  return <D.Label className={cn("px-2 pb-1 pt-1.5 text-[11px] font-medium text-muted-foreground", className)} {...props} />;
}

export function DropdownMenuSeparator({ className, ...props }: React.ComponentProps<typeof D.Separator>) {
  return <D.Separator className={cn("-mx-1 my-1 h-px bg-border", className)} {...props} />;
}

export const DropdownMenuSub = D.Sub;

export function DropdownMenuSubTrigger({ className, children, ...props }: React.ComponentProps<typeof D.SubTrigger>) {
  return (
    <D.SubTrigger
      className={cn(
        "flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-[13px] outline-none data-[highlighted]:bg-hover data-[state=open]:bg-hover [&_svg]:size-4 [&_svg]:text-muted-foreground",
        className,
      )}
      {...props}
    >
      {children}
      <ChevronRight className="ml-auto !size-3.5" />
    </D.SubTrigger>
  );
}

export function DropdownMenuSubContent({ className, ...props }: React.ComponentProps<typeof D.SubContent>) {
  return (
    <D.Portal>
      <D.SubContent
        sideOffset={4}
        className={cn(
          "z-50 min-w-44 overflow-hidden rounded-md border border-border bg-surface p-1 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.18)] animate-pop",
          className,
        )}
        {...props}
      />
    </D.Portal>
  );
}
