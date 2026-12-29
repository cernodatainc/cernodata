import * as React from "react";
import { ChevronRight } from "lucide-react";
import { useStore } from "@/core/store";
import type { Doc, StepId } from "@/core/types";
import { hrefFor } from "@/lib/router";
import { Logo } from "./Logo";
import { Stepper } from "./Stepper";

export function TopBar({ doc, step, right }: { doc: Doc; step: StepId; right?: React.ReactNode }) {
  const folder = useStore((s) => (doc.folderId ? s.folders[doc.folderId] : undefined));
  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-border bg-surface px-4">
      <div className="flex min-w-0 items-center gap-2 overflow-hidden pr-3">
        <a href={hrefFor({ name: "home" })} className="flex h-8 items-center rounded-md px-1.5 transition-opacity hover:opacity-70" aria-label="All documents">
          <Logo />
        </a>
        <ChevronRight className="size-3.5 shrink-0 text-subtle-foreground" />
        <a href={hrefFor({ name: "home" })} className="hidden text-[13px] text-muted-foreground transition-colors hover:text-foreground md:inline">
          Documents
        </a>
        <ChevronRight className="hidden size-3.5 shrink-0 text-subtle-foreground md:block" />
        {folder ? (
          <>
            <a
              href={hrefFor({ name: "home", folderId: folder.id })}
              className="hidden max-w-40 truncate text-[13px] text-muted-foreground transition-colors hover:text-foreground md:inline"
            >
              {folder.name}
            </a>
            <ChevronRight className="hidden size-3.5 shrink-0 text-subtle-foreground md:block" />
          </>
        ) : null}
        <span className="truncate text-[13px] font-medium" title={doc.name}>
          {doc.name}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {right}
        <Stepper doc={doc} current={step} />
      </div>
    </header>
  );
}
