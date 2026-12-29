import { Lightbulb, X } from "lucide-react";
import { useStore } from "@/core/store";
import { cn } from "@/lib/utils";

/** A dismissible next-step tip. All tips can be turned off from the documents page. */
export function Hint({ id, children, className }: { id: string; children: React.ReactNode; className?: string }) {
  const off = useStore((s) => s.hintsOff || s.dismissedHints.includes(id));
  if (off) return null;
  return (
    <div className={cn("flex items-start gap-2.5 rounded-md border border-border bg-surface px-3.5 py-2.5 text-[12px] animate-rise", className)}>
      <Lightbulb className="mt-px size-3.5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1 leading-snug">{children}</div>
      <button
        type="button"
        aria-label="Dismiss tip"
        onClick={() => useStore.getState().dismissHint(id)}
        className="-m-0.5 rounded-sm p-0.5 text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}
