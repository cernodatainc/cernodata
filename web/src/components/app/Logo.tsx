import { cn } from "@/lib/utils";

export function Logo({ className }: { className?: string }) {
  return <img src="/logo.svg" alt="cernodata" className={cn("h-7 w-auto max-w-none shrink-0 select-none", className)} draggable={false} />;
}
