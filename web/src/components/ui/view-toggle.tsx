import { cn } from "@/lib/utils";

export type ViewLayout = "grid" | "list";

function GridIcon() {
  return (
    <svg viewBox="0 0 15 15" className="size-[15px]" fill="none" stroke="currentColor" strokeWidth={1.2} aria-hidden>
      {[2.1, 8.68].map((y) => [2.1, 8.68].map((x) => <rect key={`${x}-${y}`} x={x} y={y} width={4.22} height={4.22} rx={1} />))}
    </svg>
  );
}

function ListIcon() {
  return (
    <svg viewBox="0 0 15 15" className="size-[15px]" fill="currentColor" aria-hidden>
      {[3.5, 7.5, 11.5].map((y) => (
        <g key={y}>
          <circle cx={2} cy={y} r={0.95} />
          <rect x={4.7} y={y - 0.7} width={8.6} height={1.4} rx={0.4} />
        </g>
      ))}
    </svg>
  );
}

const OPTIONS = [
  { value: "grid", title: "Grid", Icon: GridIcon },
  { value: "list", title: "List", Icon: ListIcon },
] as const;

/** Grid / list switch: two square cells, with a white tile sliding under the active one. */
export function ViewToggle({ value, onChange }: { value: ViewLayout; onChange: (v: ViewLayout) => void }) {
  return (
    <div role="radiogroup" aria-label="View" className="relative inline-flex shrink-0 rounded-md bg-white/40">
      <span
        aria-hidden
        className={cn(
          "absolute top-0 size-[30px] rounded-md border border-border bg-surface transition-[left] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]",
          value === "list" ? "left-[30px]" : "left-0",
        )}
      />
      {OPTIONS.map(({ value: v, title, Icon }) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={v === value}
          aria-label={title}
          title={title}
          onClick={() => onChange(v)}
          className={cn(
            "relative flex size-[30px] items-center justify-center rounded-md transition-colors duration-150",
            v === value ? "text-foreground" : "text-[#8a8f96] hover:text-foreground",
          )}
        >
          <Icon />
        </button>
      ))}
    </div>
  );
}
