import * as React from "react";
import { ArrowDown, ArrowUp, ArrowUpToLine, ChevronDown, Copy, Loader2, Lock, Minus, Play, Plug, Plus, RotateCcw } from "lucide-react";
import { PageView } from "@/components/app/PageView";
import { toast } from "sonner";
import { Hint } from "@/components/app/Hint";
import { TopBar } from "@/components/app/TopBar";
import { CustomPresetDialog } from "@/components/plan/CustomPresetDialog";
import { Expectations } from "@/components/plan/Expectations";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapse } from "@/components/ui/collapse";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { allPresets, DOC_TYPES, LANGUAGES, presetById, USE_CASES } from "@/core/catalog";
import { useStore } from "@/core/store";
import { docPlanChanges, summarizeChanges } from "@/core/planDiff";
import { docState, pct } from "@/core/simulate";
import type { Doc, UseCase } from "@/core/types";
import { formatBytes } from "@/lib/format";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { useFlip } from "@/hooks/useFlip";

const go = (doc: Doc, step: "evaluate" | "results") => navigate({ name: "doc", id: doc.id, step });

/** The buttons that move the document forward from the plan, shown in the top bar. */
function PlanActions({ doc, start, resume }: { doc: Doc; start: () => void; resume: () => void }) {
  switch (docState(doc)) {
    case "reading":
      return (
        <Button size="sm" disabled>
          <Loader2 className="animate-spin" />
          Reading file
        </Button>
      );
    case "draft":
      return (
        <Button size="sm" onClick={start}>
          <Play />
          Start parsing
        </Button>
      );
    case "running":
      return (
        <Button size="sm" variant="outline" onClick={() => go(doc, "evaluate")}>
          View progress
        </Button>
      );
    case "stopped":
      return (
        <>
          <Button size="sm" variant="ghost" onClick={start}>
            Start over
          </Button>
          <Button size="sm" onClick={resume}>
            <Play />
            Resume
          </Button>
        </>
      );
    case "outdated":
      return (
        <>
          <Button size="sm" variant="ghost" onClick={() => useStore.getState().discardPlanChanges(doc.id)}>
            Discard changes
          </Button>
          <Button size="sm" onClick={start}>
            <Play />
            Re-run
          </Button>
        </>
      );
    default:
      return (
        <Button size="sm" onClick={() => go(doc, "results")}>
          View results
        </Button>
      );
  }
}

/** Pops up a short note listing what changed whenever the plan is edited after a run. */
function usePlanChangeToast(doc: Doc) {
  const changes = docPlanChanges(doc);
  const key = changes.join("|");
  const first = React.useRef(true);
  React.useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const tid = `plan-changes-${doc.id}`;
    if (!changes.length) {
      toast.dismiss(tid);
      return;
    }
    toast("Plan changed since the last run", {
      id: tid,
      description: `${summarizeChanges(changes, 3)}. Re-run to apply.`,
      duration: 3500,
    });
  }, [key, doc.id]);
}

export function PlanPage({ doc }: { doc: Doc }) {
  const s = useStore.getState();
  const id = doc.id;
  const locked = doc.run?.status === "running";
  const [tuneOpen, setTuneOpen] = React.useState(true);
  usePlanChangeToast(doc);

  const start = () => {
    if (!doc.pageCount) return;
    s.start(id);
    go(doc, "evaluate");
  };
  const resume = () => {
    s.resume(id);
    go(doc, "evaluate");
  };

  const p = doc.plan;
  const enabledChecks = p.checks.filter((c) => c.enabled).length;

  return (
    <>
      <TopBar doc={doc} step="plan" />
      <main className="flex-1 overflow-auto">
        <div className="mx-auto max-w-6xl px-6 pb-16 pt-10">
          <div className="mb-8 animate-rise">
            <p className="mb-1 text-[12px] font-medium uppercase tracking-[0.08em] text-muted-foreground">Step 1 of 3</p>
            <h1 className="text-[22px] font-semibold tracking-[-0.01em]">How should we parse this document?</h1>
            <p className="mt-1 text-muted-foreground">
              We guessed the settings from the file name. Change anything that is wrong; the plan updates as you go.
            </p>
          </div>

          {!doc.run ? (
            <Hint id="plan-first" className="mb-6">
              Check the document type and language, then press <span className="font-medium">Start parsing</span> under the plan on the right. You can stop at any time and come back here.
            </Hint>
          ) : null}

          {locked ? (
            <div className="mb-6 flex items-center gap-2 rounded-md border border-border bg-surface px-4 py-3 text-[13px] animate-rise">
              <Lock className="size-4 text-muted-foreground" />
              The plan is locked while parsing runs. Stop the run to change it.
            </div>
          ) : null}

          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
          <fieldset disabled={locked} className="min-w-0 space-y-5">
            {/* Document profile */}
            <section className="rounded-lg border border-border bg-surface animate-rise" style={{ animationDelay: "40ms" }}>
              <div className="flex items-center gap-4 border-b border-border px-5 py-4">
                <div className="h-[57px] w-10 shrink-0 overflow-hidden rounded-[2px] shadow-[0_0_0_1px_rgba(0,0,0,0.08)]">
                  {doc.pageCount ? <PageView doc={doc} page={1} width={40} quality="thumb" /> : <div className="size-full animate-pulse bg-active" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{doc.name}</div>
                  <div className="truncate text-[12px] text-muted-foreground">
                    {doc.pageCount ? `${doc.pageCount} pages` : "Reading pages"}  /  {formatBytes(doc.sizeBytes)}
                    {doc.path ? `  /  ${doc.path}` : ""}
                  </div>
                </div>
                <CopyPlanMenu doc={doc} disabled={locked} />
              </div>
              <div className="grid gap-x-6 gap-y-5 px-5 py-5 sm:grid-cols-2">
                <Field label="Document type">
                  <Select
                    aria-label="Document type"
                    value={p.profile.docType}
                    onValueChange={(v) => s.updateProfile(id, { docType: v as Doc["plan"]["profile"]["docType"] })}
                    options={DOC_TYPES.map((d) => ({ value: d.id, label: d.label, hint: d.hint }))}
                    disabled={locked}
                  />
                </Field>
                <Field label="Language">
                  <Select
                    aria-label="Language"
                    value={p.profile.language}
                    onValueChange={(v) => s.updateProfile(id, { language: v })}
                    options={LANGUAGES.map((l) => ({ value: l.id, label: l.label }))}
                    disabled={locked}
                  />
                </Field>
                <Field label="Priority" className="sm:col-span-2">
                  <Segmented
                    className="w-full"
                    value={p.profile.priority}
                    onChange={(v) => s.updateProfile(id, { priority: v })}
                    disabled={locked}
                    options={[
                      { value: "speed", label: "Speed" },
                      { value: "balanced", label: "Balanced" },
                      { value: "precision", label: "Precision" },
                    ]}
                  />
                </Field>
                <Field label="Used for" className="sm:col-span-2">
                  <Select
                    aria-label="Used for"
                    value={p.useCase ?? "general"}
                    onValueChange={(v) => s.setUseCase(id, v as UseCase)}
                    options={USE_CASES.map((u) => ({ value: u.id, label: u.label, hint: u.hint }))}
                    disabled={locked}
                  />
                </Field>
                <label className="flex cursor-pointer items-center justify-between gap-4 rounded-md border border-border px-3 py-2.5 sm:col-span-2">
                  <span>
                    <span className="block text-[13px] font-medium">Keep everything on this machine</span>
                    <span className="block text-[12px] text-muted-foreground">Excludes presets that send pages to a hosted API.</span>
                  </span>
                  <Switch checked={p.profile.offlineOnly} onCheckedChange={(v) => s.updateProfile(id, { offlineOnly: v })} disabled={locked} />
                </label>
              </div>
            </section>


            {/* Tune */}
            <section className="rounded-lg border border-border bg-surface animate-rise" style={{ animationDelay: "120ms" }}>
              <button
                type="button"
                onClick={() => setTuneOpen((v) => !v)}
                className="flex w-full items-center gap-3 px-5 py-4 text-left"
                aria-expanded={tuneOpen}
              >
                <span className="flex-1">
                  <span className="block font-medium">Tune quality checks</span>
                  <span className="block text-[12px] text-muted-foreground">
                    Target {pct(p.targetConfidence)}  /  {enabledChecks} checks  /  {p.expectations.length} expectations
                  </span>
                </span>
                <ChevronDown className={cn("size-4 text-muted-foreground transition-transform duration-300", tuneOpen && "rotate-180")} />
              </button>
              <Collapse open={tuneOpen}>
                <div className="space-y-6 border-t border-border px-5 py-5">
                  <div>
                    <div className="mb-2 flex items-baseline justify-between">
                      <span className="text-[13px] font-medium">Accept a page at</span>
                      <span className="font-mono text-[13px] tabular-nums">{pct(p.targetConfidence)}</span>
                    </div>
                    <Slider
                      value={[Math.round(p.targetConfidence * 100)]}
                      min={50}
                      max={98}
                      step={1}
                      onValueChange={([v]) => s.setTarget(id, v / 100)}
                      disabled={locked}
                      aria-label="Target confidence"
                    />
                    <p className="mt-1.5 text-[12px] text-muted-foreground">
                      Pages below this confidence trigger a fallback to the next preset.
                    </p>
                  </div>

                  <div>
                    <div className="mb-2 text-[13px] font-medium">Checks on every page</div>
                    <div className="divide-y divide-border rounded-md border border-border">
                      {p.checks.map((c) => (
                        <div key={c.id} className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-surface-muted">
                          <span className={cn("min-w-0 flex-1", !c.enabled && "opacity-50")}>
                            <span className="block text-[13px] font-medium">{c.name}</span>
                            <span className="block text-[12px] text-muted-foreground">{c.description}</span>
                          </span>
                          <Switch aria-label={`${c.name} check`} checked={c.enabled} onCheckedChange={() => s.toggleCheck(id, c.id)} disabled={locked} />
                        </div>
                      ))}
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center justify-between gap-4 rounded-md border border-border px-3 py-2.5">
                    <span>
                      <span className="block text-[13px] font-medium">Reuse pages that already passed</span>
                      <span className="block text-[12px] text-muted-foreground">On a re-run, keep pages that passed with the same first preset.</span>
                    </span>
                    <Switch checked={p.reuseResults ?? true} onCheckedChange={(v) => s.setReuseResults(id, v)} disabled={locked} />
                  </label>

                  <Expectations doc={doc} locked={locked} />
                </div>
              </Collapse>
            </section>
          </fieldset>

          {/* Ranked presets and the action that moves the document forward. */}
          <div className="lg:sticky lg:top-6">
            <PresetList
              doc={doc}
              locked={locked}
              actions={<PlanActions doc={doc} start={start} resume={resume} />}
            />
          </div>
          </div>
        </div>
      </main>

    </>
  );
}

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <div className="mb-1.5 text-[12px] font-medium text-muted-foreground">{label}</div>
      {children}
    </div>
  );
}

function PresetList({ doc, locked, actions }: { doc: Doc; locked: boolean; actions: React.ReactNode }) {
  const s = useStore.getState();
  const p = doc.plan;
  const flipRef = useFlip<HTMLOListElement>(p.presetOrder.join(","));
  const [connect, setConnect] = React.useState(false);
  const excluded = allPresets().filter((x) => !p.presetOrder.includes(x.id) && (!p.profile.offlineOnly || x.offline));
  return (
    <section className="rounded-lg border border-border bg-surface animate-rise" style={{ animationDelay: "80ms" }}>
      <div className="px-5 pt-4">
        <div className="flex items-center justify-between gap-3">
          <div className="font-medium">Recommended plan</div>
          {p.customOrder ? (
            <Button variant="ghost" size="sm" className="-mr-2" onClick={() => s.resetRanking(doc.id)} disabled={locked}>
              <RotateCcw />
              Use recommended
            </Button>
          ) : null}
        </div>
        <div className="text-[12px] text-muted-foreground">Tried top to bottom. A preset only runs on pages the one above could not handle.</div>
        <CustomPresetDialog
          open={connect}
          onOpenChange={setConnect}
          onAdded={(pid) => {
            if (!useStore.getState().docs[doc.id]?.plan.presetOrder.includes(pid)) s.togglePreset(doc.id, pid);
          }}
        />
      </div>
      <ol ref={flipRef} className="mt-3 px-2 pb-2">
        {p.presetOrder.map((pid, i) => {
          const preset = presetById(pid);
          return (
            <li
              key={pid}
              data-flip-id={pid}
              className="group relative flex items-start gap-3 rounded-md px-3 py-3 transition-colors hover:bg-surface-muted"
            >
              <span
                className={cn(
                  "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                  i === 0 ? "bg-foreground text-white" : "border border-border-strong text-muted-foreground",
                )}
              >
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[13px] font-medium">
                  {preset.name}
                  {preset.custom ? <Badge>Custom</Badge> : null}
                </div>
                <p className="mt-0.5 text-[12px] text-muted-foreground">{p.presetWhy[pid] ?? preset.description}</p>
              </div>
              <div className="pointer-events-none absolute right-2 top-2 flex items-center gap-0.5 rounded-md bg-surface-muted opacity-0 transition-opacity group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100">
                <Tooltip content="Try this one first">
                  <Button variant="ghost" size="icon-sm" aria-label="Try first" disabled={locked || i === 0} onClick={() => s.makePrimary(doc.id, pid)}>
                    <ArrowUpToLine />
                  </Button>
                </Tooltip>
                <Tooltip content="Move up">
                  <Button variant="ghost" size="icon-sm" aria-label="Move up" disabled={locked || i === 0} onClick={() => s.movePreset(doc.id, pid, -1)}>
                    <ArrowUp />
                  </Button>
                </Tooltip>
                <Tooltip content="Move down">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Move down"
                    disabled={locked || i === p.presetOrder.length - 1}
                    onClick={() => s.movePreset(doc.id, pid, 1)}
                  >
                    <ArrowDown />
                  </Button>
                </Tooltip>
                <Tooltip content={p.presetOrder.length === 1 ? "A plan needs at least one preset" : "Remove from plan"}>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Remove from plan"
                    disabled={locked || p.presetOrder.length === 1}
                    onClick={() => s.togglePreset(doc.id, pid)}
                  >
                    <Minus />
                  </Button>
                </Tooltip>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center gap-2 border-t border-border px-5 py-3">
          {excluded.length ? <span className="text-[12px] text-muted-foreground">Not in plan:</span> : null}
          {excluded.map((x) => (
            <button
              key={x.id}
              type="button"
              disabled={locked}
              onClick={() => s.togglePreset(doc.id, x.id)}
              className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-[12px] transition-all hover:border-foreground/40 hover:bg-hover active:scale-95"
            >
              <Plus className="size-3" />
              {x.name}
            </button>
          ))}
          <button
            type="button"
            disabled={locked}
            onClick={() => setConnect(true)}
            className="inline-flex items-center gap-1 rounded-md border border-dashed border-border-strong px-2 py-0.5 text-[12px] text-muted-foreground transition-all hover:border-foreground/40 hover:text-foreground active:scale-95 disabled:opacity-50"
          >
            <Plug className="size-3" />
            Your own OCR
          </button>
        </div>
      <div className="flex gap-2 border-t border-border bg-surface-muted/50 px-5 py-4 [&>button]:h-9 [&>button]:flex-1">{actions}</div>
    </section>
  );
}

/** Copies the whole plan of another document: profile, presets, checks and expectations. */
function CopyPlanMenu({ doc, disabled }: { doc: Doc; disabled: boolean }) {
  const docs = useStore((st) => st.docs);
  const order = useStore((st) => st.order);
  const others = order.map((x) => docs[x]).filter((d) => d && d.id !== doc.id && d.run);
  if (!others.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" disabled={disabled}>
          <Copy />
          Copy plan from
          <ChevronDown className="!size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel>Use the plan of an earlier run</DropdownMenuLabel>
        {others.map((d) => (
          <DropdownMenuItem
            key={d.id}
            onSelect={() => {
              useStore.getState().copyPlanFrom(doc.id, d.id);
              toast(`Plan copied from ${d.name}`, { duration: 2500 });
            }}
          >
            <span className="min-w-0 flex-1 truncate">{d.name}</span>
            <span className="shrink-0 text-[11px] text-muted-foreground">{presetById(d.plan.presetOrder[0]).name}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
