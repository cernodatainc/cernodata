import * as React from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";

/**
 * Strip with filters under the tab bar, and just as tall. It reserves the
 * scrollbar's width; give the scrolling box below the same gutter so that
 * things on the right line up. The bottom line is a shadow, not a border, so
 * that nested tabs can draw their underline over it.
 */
export function TabToolbar({ children }: { children: React.ReactNode }) {
  return <div className="flex h-10 shrink-0 items-center gap-1 overflow-hidden px-4 shadow-[inset_0_-1px_0_var(--border)] [scrollbar-gutter:stable]">{children}</div>;
}

/** Thin bar at the bottom of a tab with actions for the ticked cards. Hidden when nothing is ticked. */
export function SelectionBar({ count, children }: { count: number; children: React.ReactNode }) {
  if (!count) return null;
  return (
    <div className="flex h-10 shrink-0 items-center justify-between border-t border-border bg-background px-4 animate-fade-in">
      <span className="text-[12px] tabular-nums">{count} selected</span>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}

export interface Choice<T extends string> {
  value: T;
  label: string;
}

/** Icon button with a list to choose one option from. The tooltip names the current one, since the icon does not. */
export function ChoiceMenu<T extends string>({
  label,
  icon,
  value,
  onChange,
  options,
}: {
  label: string;
  icon: React.ReactNode;
  value: T;
  onChange: (v: T) => void;
  options: Choice<T>[];
}) {
  const text = `${label}: ${options.find((o) => o.value === value)?.label}`;
  return (
    <DropdownMenu>
      <Tooltip content={text}>
        <DropdownMenuTrigger asChild>
          <Button size="toolbar" variant="toolbar" aria-label={text}>
            {icon}
            <ChevronDown className="!size-3" />
          </Button>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as T)}>
          {options.map((o) => (
            <DropdownMenuRadioItem key={o.value} value={o.value}>
              {o.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
