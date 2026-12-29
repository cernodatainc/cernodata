import { cn } from "@/lib/utils";

export function Progress({
  value,
  indeterminate,
  className,
  tone = "default",
}: {
  value: number;
  indeterminate?: boolean;
  className?: string;
  tone?: "default" | "success" | "warning" | "muted";
}) {
  const fill = tone === "success" ? "bg-success" : tone === "warning" ? "bg-warning" : tone === "muted" ? "bg-[#c7c9c9]" : "bg-foreground";
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      className={cn("relative h-1 w-full overflow-hidden rounded-md bg-active", className)}
    >
      <div
        className={cn("h-full rounded-md transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]", fill)}
        style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }}
      />
      {indeterminate ? (
        <div className="absolute inset-y-0 left-0 w-1/3 animate-indeterminate bg-white/35" />
      ) : null}
    </div>
  );
}
