import * as React from "react";
import { Dialog as D } from "radix-ui";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  header,
  keepOpen = false,
  side = false,
  className,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** Shown left of the close button in place of the title, which stays for screen readers. */
  header?: React.ReactNode;
  /** Only the close button closes it, for example while there are unsaved changes. */
  keepOpen?: boolean;
  /** Slide in from the right instead of centering. */
  side?: boolean;
  className?: string;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/20 animate-fade-in" />
        <D.Content
          onEscapeKeyDown={(e) => keepOpen && e.preventDefault()}
          onInteractOutside={(e) => keepOpen && e.preventDefault()}
          className={cn(
            "fixed z-50 flex flex-col bg-surface shadow-[0_24px_64px_-24px_rgba(0,0,0,0.35)] outline-none",
            side
              ? "inset-y-0 right-0 w-[460px] max-w-full border-l border-border animate-slide-in-right"
              : "left-1/2 top-1/2 max-h-[85vh] w-[520px] max-w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border animate-pop",
            className,
          )}
        >
          <div className={cn("flex gap-3 border-b border-border px-5", header ? "h-12 shrink-0 items-center" : "items-start py-4")}>
            {header}
            <div className={header ? "sr-only" : "min-w-0 flex-1"}>
              <D.Title className="text-[15px] font-semibold">{title}</D.Title>
              {description ? <D.Description className="mt-0.5 text-[12px] text-muted-foreground">{description}</D.Description> : <D.Description className="sr-only">{title}</D.Description>}
            </div>
            <D.Close className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground" aria-label="Close">
              <X className="size-4" />
            </D.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-auto px-5 py-4">{children}</div>
          {footer ? <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">{footer}</div> : null}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
