import * as React from "react";
import { Slider as S } from "radix-ui";
import { cn } from "@/lib/utils";

export function Slider({ className, ...props }: React.ComponentProps<typeof S.Root>) {
  return (
    <S.Root
      data-slot="slider"
      className={cn("relative flex h-5 w-full touch-none select-none items-center", className)}
      {...props}
    >
      <S.Track className="relative h-1 w-full grow overflow-hidden rounded-full bg-active">
        <S.Range className="absolute h-full bg-foreground" />
      </S.Track>
      <S.Thumb className="block size-3.5 rounded-full border-2 border-foreground bg-white transition-transform duration-150 hover:scale-110 focus-visible:scale-110 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/20 active:scale-95" />
    </S.Root>
  );
}
