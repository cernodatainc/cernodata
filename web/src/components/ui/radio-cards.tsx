import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * A radio group shown as cards. The inputs are native radios, so arrow keys,
 * focus and form semantics come from the browser. Layout (columns) is up to
 * the caller.
 */
export function RadioCards<T extends string>({
  value,
  onChange,
  options,
  disabled,
  className,
  "aria-label": ariaLabel,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; description: string }[];
  disabled?: boolean;
  className?: string;
  "aria-label": string;
}) {
  const id = React.useId();
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={cn("grid gap-3", disabled && "opacity-50", className)}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <label
            key={o.value}
            className={cn(
              "block rounded-md border border-border-strong bg-surface px-4 py-3 transition-colors duration-150",
              "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
              !disabled && "cursor-pointer",
              !disabled && !selected && "hover:bg-[#f5f6f7]",
            )}
          >
            <span className="flex items-center gap-2">
              <input
                type="radio"
                name={id}
                value={o.value}
                checked={selected}
                onChange={() => onChange(o.value)}
                disabled={disabled}
                aria-labelledby={`${id}-${o.value}-label`}
                aria-describedby={`${id}-${o.value}-description`}
                className="size-4 shrink-0 cursor-[inherit] appearance-none rounded-full border border-border-strong bg-surface outline-none checked:border-[5px] checked:border-control"
              />
              <span id={`${id}-${o.value}-label`} className="text-[13px] font-medium">
                {o.label}
              </span>
            </span>
            <span id={`${id}-${o.value}-description`} className="mt-1 block text-[12px] text-muted-foreground">
              {o.description}
            </span>
          </label>
        );
      })}
    </div>
  );
}
