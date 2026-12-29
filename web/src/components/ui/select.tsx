import { Select as S } from "radix-ui";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export function Select({
  value,
  onValueChange,
  options,
  disabled,
  className,
  "aria-label": ariaLabel,
}: {
  value: string;
  onValueChange: (v: string) => void;
  options: { value: string; label: string; hint?: string }[];
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <S.Root value={value} onValueChange={onValueChange} disabled={disabled}>
      <S.Trigger
        aria-label={ariaLabel}
        className={cn(
          "group/select inline-flex h-9 w-full items-center justify-between gap-2 rounded-md border border-border-strong bg-surface px-3 text-left text-[13px] transition-colors hover:border-foreground/40 disabled:opacity-50 data-[state=open]:border-foreground",
          className,
        )}
      >
        <S.Value />
        <S.Icon>
          <ChevronDown className="size-4 text-muted-foreground transition-transform duration-200 group-data-[state=open]/select:rotate-180" />
        </S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content
          position="popper"
          sideOffset={4}
          className="z-50 max-h-80 w-[var(--radix-select-trigger-width)] min-w-48 overflow-hidden rounded-md border border-border bg-surface p-1 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.18)] animate-pop"
        >
          <S.Viewport>
            {options.map((o) => (
              <S.Item
                key={o.value}
                value={o.value}
                className="relative flex cursor-default select-none flex-col rounded-sm py-1.5 pl-2 pr-8 text-[13px] outline-none data-[highlighted]:bg-hover data-[state=checked]:font-medium"
              >
                <S.ItemText>{o.label}</S.ItemText>
                {o.hint ? <span className="text-[12px] font-normal text-muted-foreground">{o.hint}</span> : null}
                <S.ItemIndicator className="absolute right-2 top-2">
                  <Check className="size-4" />
                </S.ItemIndicator>
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}
