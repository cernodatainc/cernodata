import * as React from "react";
import { Toaster, toast } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RunWatcher } from "@/components/app/RunWatcher";
import { defaultStep, isReachable } from "@/components/app/Stepper";
import { useDoc, useStore } from "@/core/store";
import type { StepId } from "@/core/types";
import { navigate, useRoute } from "@/lib/router";
import { HomePage } from "@/pages/HomePage";
import { PlanPage } from "@/pages/PlanPage";
import { EvaluatePage } from "@/pages/EvaluatePage";
import { ResultsPage } from "@/pages/ResultsPage";

export function App() {
  const route = useRoute();
  // The catalog is read through plain functions, so redraw once the backend one arrives.
  useStore((s) => s.catalogSource);
  return (
    <TooltipProvider>
      <div className="flex h-full flex-col">
        {route.name === "home" ? <HomePage key={route.folderId ?? "root"} folderId={route.folderId ?? null} /> : <DocRoute id={route.id} step={route.step} page={route.page} />}
      </div>
      <RunWatcher />
      <Toaster
        position="bottom-right"
        gap={8}
        toastOptions={{
          unstyled: true,
          classNames: {
            toast:
              "flex w-[360px] items-start gap-3 rounded-md border border-border bg-surface p-3 text-[13px] shadow-[0_10px_30px_-14px_rgba(0,0,0,0.25)]",
            title: "font-medium",
            description: "text-muted-foreground",
            actionButton:
              "ml-auto shrink-0 rounded-md bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-foreground transition-colors hover:bg-primary-hover",
            cancelButton: "ml-auto shrink-0 rounded-md px-2 py-1 text-[12px] font-medium hover:bg-hover",
            icon: "mt-0.5",
          },
        }}
      />
    </TooltipProvider>
  );
}

function DocRoute({ id, step, page }: { id: string; step: StepId; page?: number }) {
  const doc = useDoc(id);

  React.useEffect(() => {
    if (!doc) {
      toast("That document is no longer available.");
      navigate({ name: "home" }, { replace: true });
    } else if (!isReachable(doc, step)) {
      navigate({ name: "doc", id, step: defaultStep(doc) }, { replace: true });
    }
  }, [doc, id, step]);

  if (!doc || !isReachable(doc, step)) return null;
  // Keying by document id resets every bit of local UI state (selection,
  // open panels, zoom) when switching documents, so nothing leaks across.
  if (step === "plan") return <PlanPage key={doc.id} doc={doc} />;
  if (step === "evaluate") return <EvaluatePage key={doc.id} doc={doc} />;
  return <ResultsPage key={doc.id} doc={doc} initialPage={page} />;
}
