import * as React from "react";
import { ArrowDown, ArrowUp, ArrowUpToLine, ChevronDown, Copy, Ellipsis, FileText, Loader2, Lock, Minus, Play, Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Hint } from "@/components/app/Hint";
import { SharpIcon } from "@/components/app/Stepper";
import { TopBar } from "@/components/app/TopBar";
import { CustomPresetDialog } from "@/components/plan/CustomPresetDialog";
import { Expectations } from "@/components/plan/Expectations";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapse } from "@/components/ui/collapse";
import { RadioCards } from "@/components/ui/radio-cards";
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

/** "report.pdf" -> "PDF"; empty when the name has no extension. */
const fileType = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1].toUpperCase() ?? "";

const go = (doc: Doc, step: "evaluate" | "results") => navigate({ name: "doc", id: doc.id, step });

/** Solid two-pin plug inside a ring formed by its own cord. */
function PlugIcon(props: React.ComponentProps<"svg">) {
  return (
    <SharpIcon {...props}>
      <path d="M9 21.5A10 10 0 1 1 22 12c0 5-3.5 9.5-7 9.5-2.2 0-3-2.5-3-6" />
      <path d="M9 5h1.8v3H9zM13.2 5H15v3h-1.8zM7.5 9h9v3.5L13.7 16h-3.4l-2.8-3.5z" fill="currentColor" stroke="none" />
    </SharpIcon>
  );
}

/** Border and background of the Plan, Evaluate and Results buttons; hover and press come from "toolbar". */
const SECONDARY = "border border-border bg-surface";

/** The buttons that move the document forward from the plan, shown at the bottom of the plan panel. */
function PlanActions({ doc, start, resume }: { doc: Doc; start: () => void; resume: () => void }) {
  switch (docState(doc)) {
    case "reading":
      return (
        <Button size="sm" variant="action" disabled>
          <Loader2 className="animate-spin" />
          Reading file
        </Button>
      );
    case "draft":
      return (
        <Button size="sm" variant="action" onClick={start}>
          <Play />
          Start parsing
        </Button>
      );
    case "running":
      return (
        <Button size="sm" variant="toolbar" className={SECONDARY} onClick={() => go(doc, "evaluate")}>
          View progress
        </Button>
      );
    case "stopped":
      return (
        <>
          <Button size="sm" variant="toolbar" className={SECONDARY} onClick={start}>
            Start over
          </Button>
          <Button size="sm" variant="action" onClick={resume}>
            <Play />
            Resume
          </Button>
        </>
      );
    case "outdated":
      return (
        <>
          <Button size="sm" variant="toolbar" className={SECONDARY} onClick={() => useStore.getState().discardPlanChanges(doc.id)}>
            Discard changes
          </Button>
          <Button size="sm" variant="action" onClick={start}>
            <Play />
            Re-run
          </Button>
        </>
      );
    default:
      return (
        <Button size="sm" variant="action" onClick={() => go(doc, "results")}>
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

  return (
    <>
      <TopBar doc={doc} step="plan" />
      <main className="flex-1 overflow-auto">
        <div className="mx-auto max-w-6xl px-6 pb-16 pt-10">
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
            <section className="@container/profile rounded-lg border border-border bg-surface animate-rise" style={{ animationDelay: "40ms" }}>
              <div className="border-b border-border px-5 py-4">
                {/* gap-6 is the buffer: the description wraps 24px before the button. */}
                <div className="flex items-start gap-6">
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-medium">Document profile</div>
                    <div className="mt-1 text-[12px] text-muted-foreground">We guessed the settings from the file name. Change anything that is wrong. The plan updates as you go.</div>
                  </div>
                  <CopyPlanMenu doc={doc} disabled={locked} />
                </div>
              </div>
              <div className="px-5 pt-5">
                <div className="flex items-center gap-3 rounded-md border border-border px-3 py-2.5">
                  <FileText className="size-4 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium">{doc.name}</div>
                    <div className="truncate text-[12px] text-muted-foreground">
                      {[
                        fileType(doc.name),
                        formatBytes(doc.sizeBytes),
                        doc.pageCount ? `${doc.pageCount} ${doc.pageCount === 1 ? "page" : "pages"}` : "Reading pages",
                        doc.path,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                </div>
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
                  {/* 638px inside the 1px borders is a 640px wide panel. */}
                  <RadioCards
                    aria-label="Priority"
                    className="@min-[638px]/profile:grid-cols-3"
                    value={p.profile.priority}
                    onChange={(v) => s.updateProfile(id, { priority: v })}
                    disabled={locked}
                    options={[
                      { value: "speed", label: "Speed", description: "Fast parsers first. Best for clean PDFs." },
                      { value: "balanced", label: "Balanced", description: "Good accuracy without a long wait" },
                      { value: "precision", label: "Precision", description: "Most accurate parsers first. Best for scans." },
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
                className="flex w-full items-start gap-6 px-5 py-4 text-left"
                aria-expanded={tuneOpen}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium">Quality checks</span>
                  <span className="mt-1 block text-[12px] text-muted-foreground">
                    Choose what to check and how strict to be. Each page gets a confidence score based on the checks you turn on.
                  </span>
                </span>
                <ChevronDown className={cn("mt-[3px] size-4 shrink-0 text-muted-foreground transition-transform duration-300", tuneOpen && "rotate-180")} />
              </button>
              <Collapse open={tuneOpen}>
                <div className="space-y-6 border-t border-border px-5 py-5">
                  <div>
                    <div className="flex items-baseline justify-between">
                      <span className="text-[12px] font-medium">Confidence target</span>
                      <span className="font-mono text-[13px] tabular-nums">{pct(p.targetConfidence)}</span>
                    </div>
                    <p className="mb-2 text-[12px] text-muted-foreground">Pages that score lower are retried with the next preset.</p>
                    <Slider
                      value={[Math.round(p.targetConfidence * 100)]}
                      min={50}
                      max={98}
                      step={1}
                      onValueChange={([v]) => s.setTarget(id, v / 100)}
                      disabled={locked}
                      aria-label="Confidence target"
                    />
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
      <div className="mb-1.5 text-[12px] font-medium">{label}</div>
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
      <div className="border-b border-border px-5 py-4">
        {/* Same 24px buffer as in Document profile. */}
        <div className="flex items-start gap-6">
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-medium">Recommended plan</div>
            <div className="mt-1 text-[12px] text-muted-foreground">Ordered to match your choices and tried top to bottom. You can reorder presets or add more.</div>
          </div>
          {/* Always shown; there is nothing to restore until the order was changed by hand. */}
          <Tooltip content="Use recommended">
            <Button
              variant="ghost"
              size="icon-sm"
              className="-my-px size-6 shrink-0"
              aria-label="Use recommended"
              onClick={() => s.resetRanking(doc.id)}
              disabled={locked || !p.customOrder}
            >
              <RotateCcw />
            </Button>
          </Tooltip>
        </div>
        <CustomPresetDialog
          open={connect}
          onOpenChange={setConnect}
          onAdded={(pid) => {
            if (!useStore.getState().docs[doc.id]?.plan.presetOrder.includes(pid)) s.togglePreset(doc.id, pid);
          }}
        />
      </div>
      <ol ref={flipRef} className="space-y-2 px-5 py-5">
        {p.presetOrder.map((pid, i) => {
          const preset = presetById(pid);
          return (
            <li
              key={pid}
              data-flip-id={pid}
              className="flex items-start gap-3 rounded-md border border-border bg-surface px-3 py-3 transition-colors hover:bg-surface-muted"
            >
              {/* gap-3 is the buffer: text wraps 12px, half a button, before the More button. */}
              <div className="min-w-0 flex-1">
                {/* The number and the name plate share one height, 22px. */}
                <div className="flex items-center gap-2">
                  <span className="flex size-[22px] shrink-0 items-center justify-center rounded-full border border-border-strong text-[12px] font-medium tabular-nums">
                    {i + 1}
                  </span>
                  {/* No background of its own, so it always matches the card, also on hover. */}
                  <span className="flex h-[22px] min-w-0 items-center rounded-md border border-border-strong px-2 text-[13px] font-medium">
                    <span className="truncate">{preset.name}</span>
                  </span>
                  {preset.custom ? <Badge>Custom</Badge> : null}
                </div>
                <p className="mt-2 text-[12px] text-muted-foreground">{p.presetWhy[pid] ?? preset.description}</p>
              </div>
              <PresetMenu doc={doc} presetId={pid} index={i} disabled={locked} />
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center gap-2 border-t border-border px-5 py-3">
          {excluded.length ? <span className="text-[12px] font-medium">Add to plan:</span> : null}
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
            className="inline-flex h-6 items-center gap-1 rounded-md border border-dashed border-border-strong px-2 text-[12px] text-muted-foreground transition-all hover:border-foreground/40 hover:text-foreground active:scale-95 disabled:opacity-50"
          >
            <PlugIcon className="size-4 shrink-0" aria-hidden />
            Add parser
          </button>
        </div>
      <dl className="space-y-2 border-t border-border px-5 py-4 text-[13px]">
        {[
          { name: "Target", value: pct(p.targetConfidence) },
          { name: "Checks", value: p.checks.filter((c) => c.enabled).length },
          { name: "Expectations", value: p.expectations.length },
        ].map((row) => (
          <div key={row.name} className="flex items-center justify-between gap-4">
            <dt className="text-[12px] font-medium">{row.name}</dt>
            <dd className="tabular-nums">{row.value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex gap-2 border-t border-border bg-surface-muted/50 px-5 py-4 [&>button]:h-9 [&>button]:flex-1">{actions}</div>
    </section>
  );
}

/** The "More" menu of one preset: order and removal. */
function PresetMenu({ doc, presetId, index, disabled }: { doc: Doc; presetId: string; index: number; disabled: boolean }) {
  const s = useStore.getState();
  const count = doc.plan.presetOrder.length;
  return (
    <DropdownMenu>
      <Tooltip content="More">
        <DropdownMenuTrigger asChild>
          {/* The negative margins keep the button from making the row taller. */}
          <Button
            variant="ghost"
            size="icon-sm"
            className="-my-px -mr-1 size-6 shrink-0"
            aria-label="More"
            disabled={disabled}
            onFocus={(e) => {
              // Same as in CopyPlanMenu: no tooltip when focus returns after a mouse click.
              if (!e.currentTarget.matches(":focus-visible")) e.preventDefault();
            }}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent align="end">
        <DropdownMenuItem disabled={index === 0} onSelect={() => s.makePrimary(doc.id, presetId)}>
          <ArrowUpToLine />
          Try this one first
        </DropdownMenuItem>
        <DropdownMenuItem disabled={index === 0} onSelect={() => s.movePreset(doc.id, presetId, -1)}>
          <ArrowUp />
          Move up
        </DropdownMenuItem>
        <DropdownMenuItem disabled={index === count - 1} onSelect={() => s.movePreset(doc.id, presetId, 1)}>
          <ArrowDown />
          Move down
        </DropdownMenuItem>
        <DropdownMenuItem disabled={count === 1} onSelect={() => s.togglePreset(doc.id, presetId)}>
          <Minus />
          Remove from plan
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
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
      <Tooltip content="Copy plan from">
        <DropdownMenuTrigger asChild>
          {/* The negative margins keep the button from making the header taller. */}
          <Button
            variant="ghost"
            size="sm"
            className="-my-px h-6 shrink-0 gap-0.5 px-1.5"
            aria-label="Copy plan from"
            disabled={disabled}
            onFocus={(e) => {
              // Closing the menu returns focus here; without this the tooltip would pop up after a mouse click.
              if (!e.currentTarget.matches(":focus-visible")) e.preventDefault();
            }}
          >
            <Copy className="!size-3.5" />
            <ChevronDown className="!size-3 text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
      </Tooltip>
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
