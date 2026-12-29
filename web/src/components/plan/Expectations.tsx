import * as React from "react";
import { X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { expectationLabel } from "@/core/mock";
import { useStore } from "@/core/store";
import type { Doc, ElementKind, Expectation, ExpectationKind } from "@/core/types";

const KIND_LABEL: Record<ExpectationKind, string> = {
  heading: "Headings",
  text: "Text",
  count: "Count",
  table: "Table",
  question: "Question",
};

const COUNTABLE: ElementKind[] = ["heading", "paragraph", "table", "figure", "list"];

type Draft = Omit<Expectation, "id" | "label">;

const list = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/** Parses "question => answer" lines; lines without an arrow keep no answer. */
function parseQuestions(text: string): Draft[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [q, a] = l.split("=>").map((x) => x.trim());
      return { kind: "question" as const, question: q, answer: a || undefined };
    })
    .filter((d) => d.question);
}

export function Expectations({ doc, locked }: { doc: Doc; locked: boolean }) {
  const add = (d: Draft) => useStore.getState().addExpectation(doc.id, { ...d, label: expectationLabel(d) });
  const results = new Map((doc.run?.expectations ?? []).map((r) => [r.expectationId, r]));
  return (
    <div>
      <div className="mb-1 text-[13px] font-medium">Output expectations</div>
      <p className="mb-2 text-[12px] text-muted-foreground">Things the result must contain. Checked after parsing.</p>
      <ul className="mb-2 space-y-1.5">
        {doc.plan.expectations.map((e) => {
          const r = results.get(e.id);
          return (
            <li key={e.id} className="group flex items-center gap-2 rounded-md border border-border px-3 py-2 animate-rise">
              <Badge>{KIND_LABEL[e.kind]}</Badge>
              <span className="min-w-0 flex-1 truncate text-[13px]">{e.label}</span>
              {r ? <span className={r.passed ? "text-[11px] text-success" : "text-[11px] text-danger"}>{r.passed ? "Met" : "Missed"}</span> : null}
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Remove expectation"
                className="opacity-0 group-hover:opacity-100"
                disabled={locked}
                onClick={() => useStore.getState().removeExpectation(doc.id, e.id)}
              >
                <X />
              </Button>
            </li>
          );
        })}
      </ul>
      <AddExpectation locked={locked} onAdd={add} />
    </div>
  );
}

function AddExpectation({ locked, onAdd }: { locked: boolean; onAdd: (d: Draft) => void }) {
  const [kind, setKind] = React.useState<ExpectationKind>("question");
  const [a, setA] = React.useState("");
  const [b, setB] = React.useState("");
  const [mode, setMode] = React.useState<"contains" | "not_contains">("contains");
  const [element, setElement] = React.useState<ElementKind>("paragraph");

  const reset = () => {
    setA("");
    setB("");
  };

  const draft = (): Draft[] | null => {
    switch (kind) {
      case "heading":
        return [{ kind, headings: list(a) }];
      case "text":
        return a.trim() ? [{ kind, text: a.trim(), mode }] : null;
      case "count": {
        const n = Number(a);
        return n > 0 ? [{ kind, element, min: Math.floor(n) }] : null;
      }
      case "table": {
        const cols = Number(b);
        const headers = list(a);
        return headers.length || cols > 0 ? [{ kind, headers, minColumns: cols > 0 ? Math.floor(cols) : undefined }] : null;
      }
      case "question": {
        const many = parseQuestions(a);
        if (many.length > 1) return many;
        const q = a.trim();
        if (!q) return null;
        const [question, inlineAnswer] = q.split("=>").map((x) => x.trim());
        return [{ kind, question, answer: (b.trim() || inlineAnswer) || undefined }];
      }
    }
  };

  const d = draft();
  const submit = () => {
    if (!d) return;
    d.forEach(onAdd);
    reset();
  };
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !(kind === "question" && e.shiftKey)) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className="rounded-md border border-dashed border-border-strong p-2.5">
      <div className="flex gap-2">
        <Select
          className="w-32 shrink-0"
          aria-label="Expectation type"
          value={kind}
          onValueChange={(v) => {
            setKind(v as ExpectationKind);
            reset();
          }}
          options={Object.entries(KIND_LABEL).map(([value, l]) => ({ value, label: l }))}
          disabled={locked}
        />
        {kind === "heading" ? (
          <Input value={a} onChange={(e) => setA(e.target.value)} onKeyDown={onEnter} placeholder="Required headings, comma separated (empty: any title)" />
        ) : kind === "text" ? (
          <>
            <Select
              className="w-40 shrink-0"
              value={mode}
              onValueChange={(v) => setMode(v as typeof mode)}
              options={[
                { value: "contains", label: "Contains" },
                { value: "not_contains", label: "Does not contain" },
              ]}
            />
            <Input value={a} onChange={(e) => setA(e.target.value)} onKeyDown={onEnter} placeholder="Exact text" />
          </>
        ) : kind === "count" ? (
          <>
            <Input value={a} onChange={(e) => setA(e.target.value.replace(/\D/g, ""))} onKeyDown={onEnter} placeholder="At least" inputMode="numeric" className="w-24 shrink-0" />
            <Select className="min-w-0 flex-1" value={element} onValueChange={(v) => setElement(v as ElementKind)} options={COUNTABLE.map((k) => ({ value: k, label: `${k}s` }))} />
          </>
        ) : kind === "table" ? (
          <>
            <Input value={a} onChange={(e) => setA(e.target.value)} onKeyDown={onEnter} placeholder="Required headers, comma separated" />
            <Input value={b} onChange={(e) => setB(e.target.value.replace(/\D/g, ""))} onKeyDown={onEnter} placeholder="Min columns" inputMode="numeric" className="w-28 shrink-0" />
          </>
        ) : (
          <>
            <Input value={a} onChange={(e) => setA(e.target.value)} onKeyDown={onEnter} onPaste={(e) => {
              const text = e.clipboardData.getData("text");
              if (text.includes("\n")) {
                e.preventDefault();
                parseQuestions(text).forEach(onAdd);
              }
            }} placeholder="What is the EU price for the Team tier?" />
            <Input value={b} onChange={(e) => setB(e.target.value)} onKeyDown={onEnter} placeholder="Expected answer" className="w-36 shrink-0" />
          </>
        )}
        <Button variant="outline" className="h-9" onClick={submit} disabled={locked || !d}>
          Add
        </Button>
      </div>
      {kind === "question" ? (
        <p className="mt-1.5 text-[11px] text-muted-foreground">Paste many lines as "question =&gt; answer" to add them at once.</p>
      ) : null}
    </div>
  );
}
