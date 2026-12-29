import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Segmented control with a sliding indicator. The indicator is measured from
 * the selected button so it glides between options of different widths.
 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  disabled,
  className,
  size = "md",
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: React.ReactNode; title?: string }[];
  disabled?: boolean;
  className?: string;
  size?: "sm" | "md";
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [box, setBox] = React.useState<{ left: number; width: number } | null>(null);

  React.useLayoutEffect(() => {
    const el = ref.current?.querySelector<HTMLButtonElement>(`[data-value="${CSS.escape(value)}"]`);
    if (el) setBox({ left: el.offsetLeft, width: el.offsetWidth });
  }, [value, options.length]);

  return (
    <div
      ref={ref}
      role="radiogroup"
      className={cn(
        "relative inline-flex items-center rounded-md border border-border bg-hover p-0.5",
        disabled && "opacity-50",
        className,
      )}
    >
      {box ? (
        <span
          aria-hidden
          className="absolute inset-y-0.5 rounded-[4px] border border-border bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.06)] transition-[left,width] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ left: box.left, width: box.width }}
        />
      ) : null}
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          data-value={o.value}
          title={o.title}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            "relative z-10 flex-1 whitespace-nowrap rounded-[4px] font-medium transition-colors duration-150",
            size === "sm" ? "h-6 px-2 text-[12px]" : "h-7 px-3 text-[13px]",
            o.value === value ? "text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
