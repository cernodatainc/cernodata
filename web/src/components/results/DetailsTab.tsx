import * as React from "react";
import { Check, CircleAlert, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { LANGUAGES, presetById } from "@/core/catalog";
import { averageScore, compareMatrix, pct, runCounts, scoreBreakdown } from "@/core/simulate";
import type { Doc } from "@/core/types";
import { clock, duration, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { actions, EditorIntro, EditorTitle } from "./shared";

export function DetailsTab({ doc, page, onPage }: { doc: Doc; page: number; onPage: (p: number) => void }) {
  const run = doc.run!;
  const pr = run.pages[page - 1];
  const p = doc.plan;
  return (
    <div className="divide-y divide-border">
      <section className="p-4">
        <h3 className="mb-3 inline-flex h-7 items-center rounded-md border border-border bg-surface px-2 text-[12px] font-medium tabular-nums">Page {page}</h3>
        <dl className="grid items-baseline grid-cols-[110px_1fr] gap-y-1.5 text-[13px]">
          <dt className="text-[12px] font-medium">Confidence</dt>
          <dd className={cn("font-mono tabular-nums", pr.status === "passed" ? "text-success" : "text-danger")}>{pr.score !== null ? pct(pr.score) : "-"}</dd>
          <dt className="text-[12px] font-medium">Preset</dt>
          <dd>{pr.presetId ? presetById(pr.presetId).name : "-"}</dd>
          <dt className="text-[12px] font-medium">Attempts</dt>
          <dd>{pr.history.length}</dd>
        </dl>
        <WhyNot100 doc={doc} page={page} />
        <EditorTitle className="mt-4">Checks</EditorTitle>
        <ul className="space-y-1.5">
          {pr.checks.map((c) => (
            <li key={c.checkId} className="flex items-start gap-2 text-[12px]">
              {c.passed ? <Check className="mt-0.5 size-3.5 shrink-0 text-success" strokeWidth={2.5} /> : <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-danger" />}
              <span>
                <span className="font-medium">{c.name}.</span> <span className="text-muted-foreground">{c.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="p-4">
        <EditorIntro title="Check again in another language">Re-scores every page without parsing again. Useful when the language was guessed wrong.</EditorIntro>
        <Select
          aria-label="Language"
          value={p.profile.language}
          disabled={!!doc.pageJob || run.status !== "completed"}
          onValueChange={(v) => actions().setLanguageAndRescore(doc.id, v)}
          options={LANGUAGES.map((l) => ({ value: l.id, label: l.label }))}
        />
      </section>

      <Compare doc={doc} page={page} onPage={onPage} />

      <RunHistory doc={doc} />

      <section className="p-4">
        <EditorTitle>Decision log</EditorTitle>
        <ol className="max-h-80 space-y-1 overflow-auto rounded-md border border-border bg-surface-muted p-3 font-mono text-[11px] leading-relaxed">
          {run.log.map((l, i) => (
            <li key={`${l.t}-${i}`} className="flex gap-2">
              <span className="shrink-0 text-subtle-foreground">{clock(l.t)}</span>
              <span className={cn(l.level === "warn" && "text-warning", l.level === "error" && "text-danger", l.level === "success" && "text-success")}>{l.text}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="p-4">
        <EditorTitle>Plan used</EditorTitle>
        <dl className="grid items-baseline grid-cols-[110px_1fr] gap-y-1.5 text-[13px]">
          <dt className="text-[12px] font-medium">Presets</dt>
          <dd>{p.presetOrder.map((x) => presetById(x).name).join(" > ")}</dd>
          <dt className="text-[12px] font-medium">Target</dt>
          <dd className="font-mono tabular-nums">{pct(p.targetConfidence)}</dd>
          <dt className="text-[12px] font-medium">Checks</dt>
          <dd>
            {p.checks
              .filter((c) => c.enabled)
              .map((c) => (c.tolerance && c.tolerance !== "normal" ? `${c.name} (${c.tolerance})` : c.name))
              .join(", ")}
          </dd>
        </dl>
      </section>
    </div>
  );
}

/** Every preset of the plan scored on every page, side by side. */
function Compare({ doc, page, onPage }: { doc: Doc; page: number; onPage: (p: number) => void }) {
  const rows = React.useMemo(() => compareMatrix(doc), [doc]);
  const target = doc.plan.targetConfidence;
  const n = doc.pageCount ?? 0;
  const best = Array.from({ length: n }, (_, i) => Math.max(...rows.map((r) => r.scores[i])));
  return (
    <section className="p-4">
      <EditorIntro title="Presets per page">Scores each preset would get. Click a cell to open the page.</EditorIntro>
      <div className="overflow-auto rounded-md border border-border">
        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr className="bg-surface-muted text-foreground">
              <th className="sticky left-0 bg-surface-muted px-2 py-1.5 text-left font-medium">Preset</th>
              {Array.from({ length: n }, (_, i) => (
                <th key={i} className={cn("px-1.5 py-1.5 text-center font-mono", i + 1 === page ? "font-semibold" : "font-normal")}>
                  {i + 1}
                </th>
              ))}
              <th className="px-2 py-1.5 text-right font-medium">Avg</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.presetId} className="border-t border-border">
                <td className="sticky left-0 whitespace-nowrap bg-surface px-2 py-1.5">{presetById(r.presetId).name}</td>
                {r.scores.map((s, i) => (
                  <td key={i} className="p-0.5">
                    <button
                      type="button"
                      onClick={() => onPage(i + 1)}
                      title={`Page ${i + 1}: ${pct(s)}`}
                      className={cn(
                        "w-full rounded-md py-1 text-center font-mono tabular-nums transition-colors hover:outline hover:outline-1 hover:outline-foreground/40",
                        s >= target ? "bg-success-soft text-success" : "bg-danger-soft text-danger",
                        s === best[i] && "font-semibold",
                        i + 1 === page && "outline outline-1 outline-foreground",
                      )}
                    >
                      {Math.round(s * 100)}
                    </button>
                  </td>
                ))}
                <td className="px-2 py-1.5 text-right font-mono tabular-nums">{pct(r.avg)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function RunHistory({ doc }: { doc: Doc }) {
  const run = doc.run!;
  const all = [run, ...doc.pastRuns];
  return (
    <section className="p-4">
      {all.length === 1 ? <EditorIntro title="Runs">This is the first run of this document.</EditorIntro> : <EditorTitle>Runs</EditorTitle>}
      <ol className="space-y-1.5">
        {all.map((r, i) => {
          const c = runCounts(r);
          const current = i === 0;
          return (
            <li key={r.id} className={cn("flex items-center gap-3 rounded-md border px-3 py-2", current ? "border-foreground" : "border-border")}>
              <History className="size-3.5 shrink-0 text-foreground" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[12px]">
                  <span className="font-medium">{timeAgo(r.startedAt)}</span>
                  <span className="font-mono tabular-nums text-muted-foreground">{r.pages.some((p) => p.score !== null) ? pct(averageScore(r)) : "-"}</span>
                </div>
                <div className="truncate text-[11px] text-muted-foreground">
                  {c.passed}/{c.total} passed / {r.attempts.map((a) => presetById(a.presetId).name).join(", ")} / {duration((r.finishedAt ?? r.startedAt) - r.startedAt)}
                  {r.status === "stopped" ? " / stopped" : ""}
                </div>
              </div>
              {current ? (
                <span className="text-[11px] text-muted-foreground">Current</span>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => actions().restoreRun(doc.id, r.id)}>
                  Open
                </Button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Shows a page score as 100% minus what each check and the engine took off. */
function WhyNot100({ doc, page }: { doc: Doc; page: number }) {
  const pr = doc.run!.pages[page - 1];
  const parts = scoreBreakdown(doc, pr);
  if (pr.score === null) return null;
  const missing = Math.round((1 - pr.score) * 100);
  return (
    <div className="mt-3 rounded-md border border-border p-3">
      <div className="mb-0.5 flex items-baseline justify-between text-[12px]">
        <span className="font-medium">Why not 100%</span>
        <span className="font-mono tabular-nums text-muted-foreground">-{missing} points</span>
      </div>
      <p className="mb-2.5 text-[11px] text-muted-foreground">
        A page starts at 100%. Each check and the engine take points off for what they are unsure about. The page passes when it stays at or above the {pct(doc.plan.targetConfidence)} target.
      </p>
      {/* Stacked bar: score plus each deduction. */}
      <div className="mb-2.5 flex h-1.5 overflow-hidden rounded-md bg-surface-muted">
        <span className={pr.status === "passed" ? "bg-success" : "bg-danger"} style={{ width: `${(pr.score ?? 0) * 100}%` }} />
        {parts.map((d, i) => (
          <span key={d.label} className="border-l border-surface bg-foreground" style={{ width: `${d.points}%`, opacity: 0.55 - i * 0.08 }} />
        ))}
      </div>
      {/* The number column is as wide as its longest number. */}
      <ul className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
        {parts.map((d) => (
          <li key={d.label} className="col-span-2 grid grid-cols-subgrid items-start text-[11px]">
            <span className="font-mono tabular-nums">-{d.points}</span>
            <span className="min-w-0">
              <span className="font-medium">{d.label}.</span> <span className="text-muted-foreground">{d.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
