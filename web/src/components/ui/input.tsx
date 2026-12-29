import * as React from "react";
import { cn } from "@/lib/utils";

export const inputClass =
  "h-9 w-full min-w-0 rounded-md border border-border-strong bg-surface px-3 text-[13px] outline-none transition-colors placeholder:text-subtle-foreground hover:border-foreground/40 focus:border-foreground disabled:opacity-50";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => <input ref={ref} className={cn(inputClass, className)} {...props} />,
);
Input.displayName = "Input";

/** "hint" sits under the control, "description" between the label and the control. */
export function Field({
  label,
  description,
  hint,
  children,
  className,
}: {
  label: string;
  description?: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("block", className)}>
      <span className={cn("block text-[12px] font-medium", description ? "mb-0.5" : "mb-1.5")}>{label}</span>
      {description ? <span className="mb-1.5 block text-[11px] text-muted-foreground">{description}</span> : null}
      {children}
      {hint ? <span className="mt-1 block text-[11px] text-muted-foreground">{hint}</span> : null}
    </label>
  );
}
