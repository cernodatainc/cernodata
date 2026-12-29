import * as React from "react";
import { ChevronLeft, Columns3, Lock, LockOpen, Merge, Plus, Rows3, ScanText, Scissors, Square, Table2, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, inputClass } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { presetById } from "@/core/catalog";
import { alignmentScore, mergeElements, reparseTable, splitElement, tableText, type ReparseOptions } from "@/core/elements";
import { newId } from "@/core/mock";
import { pct } from "@/core/simulate";
import type { Doc, DocElement, ElementKind } from "@/core/types";
import { cn } from "@/lib/utils";
import { actions, ELEMENT_KINDS, KIND_LABEL, SectionTitle, type Selection, type ViewOptions } from "./shared";

export function ElementTab({
  doc,
  sel,
  view,
  onSelect,
  onClear,
}: {
  doc: Doc;
  sel: Selection;
  view: ViewOptions;
  onSelect: (el: DocElement, shift: boolean) => void;
  onClear: () => void;
}) {
  const el = sel.elementId ? doc.elements.find((e) => e.id === sel.elementId) : undefined;
  const second = sel.secondId ? doc.elements.find((e) => e.id === sel.secondId) : undefined;
  if (el && second) return <MergePanel doc={doc} a={el} b={second} onDone={(id) => onSelect(doc.elements.find((e) => e.id === id) ?? el, false)} onCancel={() => onSelect(el, false)} />;
  if (el) return <ElementEditor key={el.id} doc={doc} el={el} onBack={onClear} />;
  return <ElementList doc={doc} sel={sel} view={view} onSelect={onSelect} />;
}

/* ------------------------------------------------------------------ */
/* List                                                                */
/* ------------------------------------------------------------------ */

function ElementList({ doc, sel, view, onSelect }: { doc: Doc; sel: Selection; view: ViewOptions; onSelect: (el: DocElement, shift: boolean) => void }) {
  const [scope, setScope] = React.useState<"page" | "all">("page");
  const els = doc.elements.filter((e) => (scope === "all" || e.page === sel.page) && view.kinds.includes(e.kind));
  const hidden = ELEMENT_KINDS.length - view.kinds.length;
  let lastPage = 0;
  return (
    <div className="p-4">
      <div className="mb-3 flex items-center gap-2">
        <Segmented
          size="sm"
          value={scope}
          onChange={setScope}
          options={[
            { value: "page", label: `Page ${sel.page}` },
            { value: "all", label: "All pages" },
          ]}
        />
        <span className="flex-1" />
        <span className="text-[11px] text-muted-foreground">
          {els.length} element{els.length === 1 ? "" : "s"}
          {hidden ? `, ${hidden} type${hidden > 1 ? "s" : ""} hidden` : ""}
        </span>
      </div>
      <p className="mb-3 text-[12px] text-muted-foreground">Reading order. Click to edit, Shift + click a second element to merge.</p>
      <ol className="space-y-1.5">
        {els.map((el, i) => {
          const header = scope === "all" && el.page !== lastPage;
          lastPage = el.page;
          return (
            <React.Fragment key={el.id}>
              {header ? <li className="pb-0.5 pt-2 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground first:pt-0">Page {el.page}</li> : null}
              <li>
                <button
                  type="button"
                  onClick={(e) => onSelect(el, e.shiftKey)}
                  className="group w-full rounded-md border border-border px-3 py-2 text-left transition-colors hover:border-border-strong"
                >
                  <span className="mb-1 flex items-center gap-2">
                    <span className="font-mono text-[10px] text-subtle-foreground">{String(i + 1).padStart(2, "0")}</span>
                    <span className="rounded-sm border border-border bg-surface-muted px-1.5 text-[11px] font-medium text-muted-foreground">{KIND_LABEL[el.kind]}</span>
                    {el.manual ? <Badge tone="accent">Added</Badge> : el.edited ? <Badge tone="accent">Edited</Badge> : null}
                    {el.locked ? <Lock className="size-3 text-muted-foreground" /> : null}
                  </span>
                  {el.kind === "table" && el.rows ? (
                    <span className="block truncate text-[12px] text-muted-foreground">
                      Table, {el.rows.length} rows x {el.rows[0]?.length ?? 0} columns
                    </span>
                  ) : (
                    <span className={cn("line-clamp-2 text-[12px] leading-snug", el.kind === "heading" && "text-[13px] font-medium", !el.text && "italic text-muted-foreground")}>
                      {el.text || "Empty section"}
                    </span>
                  )}
                </button>
              </li>
            </React.Fragment>
          );
        })}
      </ol>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Editor                                                              */
/* ------------------------------------------------------------------ */

const patchEl = (doc: Doc, id: string, patch: Partial<DocElement>) =>
  actions().editElements(doc.id, (els) => els.map((e) => (e.id === id ? { ...e, ...patch, edited: true } : e)));

function ElementEditor({ doc, el, onBack }: { doc: Doc; el: DocElement; onBack: () => void }) {
  const issue = doc.issues.find((i) => i.elementId === el.id && i.status === "open");
  return (
    <div className="divide-y divide-border animate-fade-in">
      <div className="flex items-center gap-2 px-4 py-3">
        <Button variant="ghost" size="sm" className="-ml-2" onClick={onBack}>
          <ChevronLeft />
          Elements
        </Button>
        <span className="flex-1" />
        {el.manual ? <Badge tone="accent">Added by hand</Badge> : el.edited ? <Badge tone="accent">Edited</Badge> : null}
        <span className="text-[11px] text-muted-foreground">Page {el.page}</span>
      </div>

      {issue ? (
        <div className="px-4 py-3 text-[12px]">
          <span className={cn("font-medium", issue.severity === "error" ? "text-danger" : "text-warning")}>{issue.title}.</span>{" "}
          <span className="text-muted-foreground">{issue.why}</span>
        </div>
      ) : null}

      <section className="px-4 py-3.5">
        <div className="grid grid-cols-[1fr_auto] items-end gap-3">
          <Field label="Type">
            <Select
              aria-label="Element type"
              value={el.kind}
              onValueChange={(v) => patchEl(doc, el.id, { kind: v as ElementKind })}
              options={ELEMENT_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))}
            />
          </Field>
          <Button
            variant="outline"
            className="h-9"
            onClick={() => {
              actions().editElements(doc.id, (els) => els.filter((e) => e.id !== el.id));
              onBack();
            }}
          >
            <Trash2 />
            Delete
          </Button>
        </div>
      </section>

      {el.kind === "table" ? <TableSection doc={doc} el={el} /> : <TextSection doc={doc} el={el} />}

      <SectionOcr doc={doc} el={el} />

      <PositionSection doc={doc} el={el} />
    </div>
  );
}

function TextSection({ doc, el }: { doc: Doc; el: DocElement }) {
  const [text, setText] = React.useState(el.text);
  const [cursor, setCursor] = React.useState<number | null>(null);
  const ref = React.useRef<HTMLTextAreaElement>(null);
  React.useEffect(() => setText(el.text), [el.text]);
  const changed = text.trim() !== el.text;
  const lineBreak = el.text.indexOf("\n");
  const canSplit = cursor !== null && cursor > 0 && cursor < el.text.length && !changed;
  const split = (at: number) => {
    const id = newId("el");
    actions().editElements(doc.id, (els) => splitElement(els, el.id, at, id) ?? els);
  };
  return (
    <section className="px-4 py-3.5">
      <SectionTitle>Text</SectionTitle>
      <textarea
        ref={ref}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onSelect={(e) => setCursor((e.target as HTMLTextAreaElement).selectionStart)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && changed) patchEl(doc, el.id, { text: text.trim() });
          if (e.key === "Escape") setText(el.text);
        }}
        rows={Math.min(10, Math.max(3, Math.ceil(text.length / 52)))}
        placeholder="No text yet. Read the area with OCR below, or type it."
        className="w-full resize-none rounded-md border border-border-strong bg-surface px-2.5 py-2 text-[12px] leading-snug outline-none transition-colors hover:border-foreground/40 focus:border-foreground"
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={!changed || !text.trim()} onClick={() => patchEl(doc, el.id, { text: text.trim() })}>
          Save text
        </Button>
        {changed ? (
          <Button size="sm" variant="ghost" onClick={() => setText(el.text)}>
            Cancel
          </Button>
        ) : (
          <>
            <Button size="sm" variant="outline" disabled={!canSplit} onClick={() => cursor !== null && split(cursor)} title="Place the text cursor where the element should be split">
              <Scissors />
              Split at cursor
            </Button>
            {lineBreak > 0 ? (
              <Button size="sm" variant="ghost" onClick={() => split(lineBreak)}>
                Split at line break
              </Button>
            ) : null}
          </>
        )}
      </div>
      {!changed && !canSplit ? <p className="mt-1.5 text-[11px] text-muted-foreground">Click in the text to choose where to split.</p> : null}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Tables                                                              */
/* ------------------------------------------------------------------ */

function setRows(doc: Doc, el: DocElement, rows: string[][]) {
  patchEl(doc, el.id, { rows, text: tableText(rows) });
}

function TableSection({ doc, el }: { doc: Doc; el: DocElement }) {
  const rows = el.rows ?? [[el.text]];
  const [open, setOpen] = React.useState(false);
  const [reparse, setReparse] = React.useState(false);
  const cols = Math.max(...rows.map((r) => r.length));
  const score = alignmentScore(rows);
  return (
    <section className="px-4 py-3.5">
      <div className="mb-2.5 flex items-center gap-2">
        <SectionTitle>Table</SectionTitle>
        <span className="mb-2.5 flex-1 text-right text-[11px] text-muted-foreground">
          {rows.length} x {cols} / aligned {pct(score)}
        </span>
      </div>
      <div className="max-h-72 overflow-auto rounded-md border border-border">
        <table className="w-full border-collapse text-[11px]">
          <tbody>
            {rows.map((r, ri) => (
              <tr key={ri} className={cn("group/row border-b border-border last:border-b-0", ri === 0 && "bg-surface-muted font-medium")}>
                {Array.from({ length: cols }, (_, ci) => (
                  <td key={ci} className="border-r border-border p-0 last:border-r-0">
                    <CellInput
                      value={r[ci] ?? ""}
                      onCommit={(v) => setRows(doc, el, rows.map((row, i) => (i === ri ? Array.from({ length: cols }, (_, j) => (j === ci ? v : row[j] ?? "")) : row)))}
                    />
                  </td>
                ))}
                <td className="w-5 p-0">
                  <button
                    type="button"
                    aria-label={`Remove row ${ri + 1}`}
                    disabled={rows.length < 2}
                    onClick={() => setRows(doc, el, rows.filter((_, i) => i !== ri))}
                    className="flex size-5 items-center justify-center text-muted-foreground opacity-0 hover:text-danger group-hover/row:opacity-100"
                  >
                    <X className="size-3" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" variant="ghost" onClick={() => setRows(doc, el, [...rows, Array(cols).fill("")])}>
          <Plus />
          Row
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setRows(doc, el, rows.map((r, i) => [...r, i === 0 ? `Column ${cols + 1}` : ""]))}>
          <Plus />
          Column
        </Button>
        <Button size="sm" variant="ghost" disabled={cols < 2} onClick={() => setRows(doc, el, rows.map((r) => r.slice(0, cols - 1)))}>
          <X />
          Last column
        </Button>
        <span className="flex-1" />
        <Button size="sm" variant="outline" onClick={() => setReparse(true)}>
          Re-parse
        </Button>
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          <Table2 />
          Open
        </Button>
      </div>
      <TableDialog open={open} onOpenChange={setOpen} rows={rows} title={el.text.split("\n")[0]?.slice(0, 60) || "Table"} />
      <ReparseDialog open={reparse} onOpenChange={setReparse} rows={rows} onApply={(r) => setRows(doc, el, r)} />
    </section>
  );
}

function CellInput({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [v, setV] = React.useState(value);
  React.useEffect(() => setV(value), [value]);
  return (
    <input
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v !== value && onCommit(v)}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") setV(value);
      }}
      className="w-full min-w-16 bg-transparent px-1.5 py-1 outline-none focus:bg-accent-soft/50"
    />
  );
}

function TableDialog({ open, onOpenChange, rows, title }: { open: boolean; onOpenChange: (o: boolean) => void; rows: string[][]; title: string }) {
  const [mode, setMode] = React.useState<"grid" | "rows" | "columns">("grid");
  const header = rows[0] ?? [];
  const body = rows.slice(1);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title} description={`${body.length} rows, ${header.length} columns`} className="w-[860px]">
      <Segmented
        size="sm"
        value={mode}
        onChange={setMode}
        className="mb-4"
        options={[
          { value: "grid", label: "Grid" },
          { value: "rows", label: <span className="flex items-center gap-1.5"><Rows3 className="size-3.5" />Rows</span> },
          { value: "columns", label: <span className="flex items-center gap-1.5"><Columns3 className="size-3.5" />Columns</span> },
        ]}
      />
      {mode === "grid" ? (
        <div className="overflow-auto rounded-md border border-border">
          <table className="w-full border-collapse text-[12px]">
            <thead className="sticky top-0 bg-surface-muted">
              <tr>
                {header.map((h, i) => (
                  <th key={i} className="border-b border-r border-border px-2.5 py-1.5 text-left font-medium last:border-r-0">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((r, ri) => (
                <tr key={ri} className="border-b border-border last:border-b-0 hover:bg-surface-muted/60">
                  {header.map((_, ci) => (
                    <td key={ci} className="border-r border-border px-2.5 py-1.5 font-mono tabular-nums last:border-r-0">
                      {r[ci] ?? ""}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : mode === "rows" ? (
        <ol className="space-y-2">
          {body.map((r, ri) => (
            <li key={ri} className="rounded-md border border-border px-3 py-2">
              <div className="mb-1 text-[11px] text-muted-foreground">Row {ri + 1}</div>
              <dl className="grid grid-cols-[160px_1fr] gap-y-0.5 text-[12px]">
                {header.map((h, ci) => (
                  <React.Fragment key={ci}>
                    <dt className="text-muted-foreground">{h}</dt>
                    <dd className="font-mono tabular-nums">{r[ci] ?? ""}</dd>
                  </React.Fragment>
                ))}
              </dl>
            </li>
          ))}
        </ol>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {header.map((h, ci) => (
            <div key={ci} className="rounded-md border border-border px-3 py-2">
              <div className="mb-1 text-[12px] font-medium">{h}</div>
              <ul className="space-y-0.5 font-mono text-[12px] tabular-nums text-muted-foreground">
                {body.map((r, ri) => (
                  <li key={ri}>{r[ci] || "-"}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}

function ReparseDialog({ open, onOpenChange, rows, onApply }: { open: boolean; onOpenChange: (o: boolean) => void; rows: string[][]; onApply: (r: string[][]) => void }) {
  const [o, setO] = React.useState<ReparseOptions>({ headerRow: 0, stripTitle: false, trim: true, skipEmpty: true, delimiter: "" });
  const preview = React.useMemo(() => reparseTable(rows, o), [rows, o]);
  const before = alignmentScore(rows);
  const after = alignmentScore(preview);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Re-parse table"
      description="Fix the header row, title banners and merged cells, then apply."
      footer={
        <>
          <span className="mr-auto text-[12px] text-muted-foreground">
            Alignment {pct(before)} to <span className={cn("font-medium", after > before ? "text-success" : after < before ? "text-danger" : "text-foreground")}>{pct(after)}</span>
          </span>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              onApply(preview);
              onOpenChange(false);
            }}
          >
            Apply
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Header row" hint="Which row holds the column names">
          <Select
            value={String(o.headerRow)}
            onValueChange={(v) => setO({ ...o, headerRow: Number(v) })}
            options={rows.slice(0, 6).map((r, i) => ({ value: String(i), label: `Row ${i + 1}: ${r.join(" ").slice(0, 28)}` }))}
          />
        </Field>
        <Field label="Split cells on" hint="Leave empty to keep cells as they are">
          <Input value={o.delimiter} onChange={(e) => setO({ ...o, delimiter: e.target.value })} placeholder="e.g. ; or |" />
        </Field>
      </div>
      <div className="mt-3 space-y-2">
        <Toggle label="Remove a title banner above the header" checked={o.stripTitle} onChange={(v) => setO({ ...o, stripTitle: v })} />
        <Toggle label="Trim spaces in cells" checked={o.trim} onChange={(v) => setO({ ...o, trim: v })} />
        <Toggle label="Skip empty rows" checked={o.skipEmpty} onChange={(v) => setO({ ...o, skipEmpty: v })} />
      </div>
      <div className="mt-4 max-h-56 overflow-auto rounded-md border border-border">
        <table className="w-full border-collapse text-[11px]">
          <tbody>
            {preview.map((r, ri) => (
              <tr key={ri} className={cn("border-b border-border last:border-b-0", ri === 0 && "bg-surface-muted font-medium")}>
                {r.map((c, ci) => (
                  <td key={ci} className="border-r border-border px-1.5 py-1 last:border-r-0">
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Dialog>
  );
}

const Toggle = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex cursor-pointer items-center justify-between gap-3 text-[13px]">
    {label}
    <Switch checked={checked} onCheckedChange={onChange} />
  </label>
);

/* ------------------------------------------------------------------ */
/* Section OCR                                                         */
/* ------------------------------------------------------------------ */

function SectionOcr({ doc, el }: { doc: Doc; el: DocElement }) {
  const ocrPresets = doc.plan.presetOrder.filter((p) => presetById(p).ocr);
  const options = ocrPresets.length ? ocrPresets : doc.plan.presetOrder;
  const [preset, setPreset] = React.useState(options[0]);
  const [straighten, setStraighten] = React.useState(false);
  const job = doc.pageJob;
  const busy = job?.elementId === el.id;
  const empty = !el.text.trim();
  return (
    <section className={cn("px-4 py-3.5", empty && "bg-accent-soft/30")}>
      <SectionTitle>Read this area</SectionTitle>
      <p className="mb-3 text-[12px] text-muted-foreground">
        {empty ? "This section has no text yet. Read it with OCR." : "Parse only this box again, for example after resizing it."}
      </p>
      {busy ? (
        <div className="flex items-center justify-between gap-2 animate-fade-in">
          <span className="flex items-center gap-2 text-[12px]">
            <span className="size-1.5 rounded-full bg-foreground animate-pulse-dot" />
            Reading with {presetById(job!.presetId).name}
          </span>
          <Button size="sm" variant="outline" onClick={() => actions().cancelPageJob(doc.id)}>
            <Square className="!size-3 fill-current" />
            Stop
          </Button>
        </div>
      ) : (
        <>
          <div className="flex gap-2">
            <Select className="min-w-0 flex-1" aria-label="OCR preset" value={preset} onValueChange={setPreset} options={options.map((p) => ({ value: p, label: presetById(p).name }))} />
            <Button className="h-9" variant={empty ? "default" : "outline"} disabled={!!job} onClick={() => actions().ocrSection(doc.id, el.id, preset, straighten)}>
              <ScanText />
              Read
            </Button>
          </div>
          <div className="mt-2.5">
            <Toggle label="Straighten a skewed crop first" checked={straighten} onChange={setStraighten} />
          </div>
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Position                                                            */
/* ------------------------------------------------------------------ */

function PositionSection({ doc, el }: { doc: Doc; el: DocElement }) {
  const labels = ["X", "Y", "Width", "Height"];
  return (
    <section className="px-4 py-3.5">
      <div className="mb-2.5 flex items-center">
        <SectionTitle>Position, % of page</SectionTitle>
        <span className="flex-1" />
        <Button
          size="sm"
          variant={el.locked ? "default" : "ghost"}
          className="-mt-2.5"
          onClick={() => patchEl(doc, el.id, { locked: !el.locked })}
          title={el.locked ? "Anchored: the box cannot be moved on the page" : "Anchor the box so it cannot be moved by accident"}
        >
          {el.locked ? <Lock /> : <LockOpen />}
          {el.locked ? "Anchored" : "Anchor"}
        </Button>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {el.bbox.map((v, i) => (
          <NumberBox
            key={i}
            label={labels[i]}
            value={v * 100}
            disabled={el.locked}
            onCommit={(n) => {
              const b = [...el.bbox] as DocElement["bbox"];
              b[i] = Math.max(0, Math.min(100, n)) / 100;
              patchEl(doc, el.id, { bbox: b });
            }}
          />
        ))}
      </div>
      {!el.locked ? <p className="mt-2 text-[11px] text-muted-foreground">Or drag the box and its handles on the page.</p> : null}
    </section>
  );
}

function NumberBox({ label, value, onCommit, disabled }: { label: string; value: number; onCommit: (n: number) => void; disabled?: boolean }) {
  const [v, setV] = React.useState(value.toFixed(1));
  React.useEffect(() => setV(value.toFixed(1)), [value]);
  const commit = () => {
    const n = Number(v);
    if (Number.isFinite(n) && Math.abs(n - value) > 0.04) onCommit(n);
    else setV(value.toFixed(1));
  };
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] text-muted-foreground">{label}</span>
      <input
        value={v}
        disabled={disabled}
        inputMode="decimal"
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        className={cn(inputClass, "h-8 px-2 font-mono text-[12px] tabular-nums")}
      />
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* Merge                                                               */
/* ------------------------------------------------------------------ */

function MergePanel({ doc, a, b, onDone, onCancel }: { doc: Doc; a: DocElement; b: DocElement; onDone: (id: string) => void; onCancel: () => void }) {
  const [first, second] = a.bbox[1] <= b.bbox[1] ? [a, b] : [b, a];
  const sameKind = a.kind === b.kind;
  return (
    <div className="p-4 animate-fade-in">
      <SectionTitle>Merge two elements</SectionTitle>
      <ol className="space-y-2">
        {[first, second].map((el, i) => (
          <li key={el.id} className="rounded-md border border-border px-3 py-2">
            <div className="mb-1 flex items-center gap-2 text-[11px] text-muted-foreground">
              <span className="font-mono">{i + 1}</span>
              {KIND_LABEL[el.kind]}
            </div>
            <p className="line-clamp-3 text-[12px] leading-snug">{el.text || "Empty section"}</p>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-[12px] text-muted-foreground">
        The result keeps the type {KIND_LABEL[first.kind].toLowerCase()} and one box around both.
        {!sameKind ? " The two elements have different types." : ""}
      </p>
      <div className="mt-3 flex gap-2">
        <Button
          size="sm"
          onClick={() => {
            let id = first.id;
            actions().editElements(doc.id, (els) => {
              const r = mergeElements(els, a.id, b.id);
              if (!r) return els;
              id = r.id;
              return r.elements;
            });
            onDone(id);
          }}
        >
          <Merge />
          Merge
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
