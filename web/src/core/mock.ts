/**
 * Deterministic mock data: random numbers, page layouts and new documents.
 * Everything is derived from a document seed, so the same document always
 * produces the same pages, scores and issues.
 */
import { DEFAULT_TARGET, defaultChecks, rankPresets } from "./catalog";
import type { BBox, Doc, DocElement, DocType, Expectation, Plan, Profile } from "./types";

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32: small, fast, deterministic. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const seeded = (...parts: (string | number)[]): (() => number) => rng(hashString(parts.join("|")));

let idCounter = 0;
export function newId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
}

/** Pages that look scanned (no text layer) for a given document. */
export function isScannedPage(doc: Pick<Doc, "seed" | "plan">, page: number): boolean {
  if (doc.plan.profile.docType === "scanned_form") return true;
  return seeded(doc.seed, "scan", page)() < 0.16;
}

export function guessDocType(fileName: string): DocType {
  const n = fileName.toLowerCase();
  if (/(invoice|faktura|financ|balance|annual|report|q[1-4])/.test(n)) return "financial_report";
  if (/(scan|form|contract|umowa|signed)/.test(n)) return "scanned_form";
  if (/(ledger|sheet|table|statement)/.test(n)) return "tabular_ledger";
  if (/(paper|article|journal|study)/.test(n)) return "multicolumn_article";
  if (/(deck|slides|brochure|marketing)/.test(n)) return "mixed_text_image";
  return "general_text";
}

export function defaultProfile(fileName: string): Profile {
  return {
    docType: guessDocType(fileName),
    language: "en",
    priority: "balanced",
    offlineOnly: true,
  };
}

export function expectationLabel(e: Omit<Expectation, "id" | "label">): string {
  switch (e.kind) {
    case "heading":
      return e.headings?.length ? `Headings: ${e.headings.join(", ")}` : "Document has a title";
    case "text":
      return `${e.mode === "not_contains" ? "Does not contain" : "Contains"} "${e.text ?? ""}"`;
    case "count":
      return `At least ${e.min ?? 1} ${e.element ?? "paragraph"}${(e.min ?? 1) > 1 ? "s" : ""}`;
    case "table": {
      const parts = [];
      if (e.headers?.length) parts.push(`headers ${e.headers.join(", ")}`);
      if (e.minColumns) parts.push(`${e.minColumns}+ columns`);
      return `Table with ${parts.join(" and ") || "any shape"}`;
    }
    case "question":
      return e.answer ? `${e.question} => ${e.answer}` : e.question ?? "";
  }
}

function exp(e: Omit<Expectation, "id" | "label">): Expectation {
  return { ...e, id: newId("exp"), label: expectationLabel(e) };
}

export function defaultExpectations(docType: DocType): Expectation[] {
  const base: Expectation[] = [exp({ kind: "heading" })];
  if (docType === "financial_report" || docType === "tabular_ledger") {
    base.push(exp({ kind: "table", minColumns: 4 }));
    base.push(exp({ kind: "question", question: "What is the total amount?" }));
  } else if (docType === "scanned_form") {
    base.push(exp({ kind: "text", text: "Signature", mode: "contains" }));
  } else {
    base.push(exp({ kind: "count", element: "paragraph", min: 3 }));
  }
  return base;
}

export function planFromProfile(profile: Profile, previous?: Plan): Plan {
  const ranked = rankPresets(profile);
  return {
    profile,
    presetOrder: ranked.map((r) => r.presetId),
    presetWhy: Object.fromEntries(ranked.map((r) => [r.presetId, r.why])),
    customOrder: false,
    targetConfidence: previous?.targetConfidence ?? DEFAULT_TARGET,
    checks: previous?.checks ?? defaultChecks(),
    expectations: previous?.expectations ?? defaultExpectations(profile.docType),
    useCase: previous?.useCase ?? "general",
    reuseResults: previous?.reuseResults ?? true,
  };
}

/* ------------------------------------------------------------------ */
/* Page layout                                                         */
/* ------------------------------------------------------------------ */

const TEXT: Record<DocType, { title: string; headings: string[]; sentences: string[]; table: string[] }> = {
  general_text: {
    title: "Project Overview",
    headings: ["Background", "Scope", "Approach", "Timeline", "Risks", "Next steps"],
    sentences: [
      "The project aims to reduce manual review time across incoming documents.",
      "Each stage is measured against a clear quality target before it moves on.",
      "Stakeholders receive a short summary at the end of every milestone.",
      "Open questions are tracked in a shared log and reviewed weekly.",
    ],
    table: ["Milestone", "Owner", "Due", "Status"],
  },
  financial_report: {
    title: "Annual Financial Statement 2023",
    headings: ["Revenue", "Operating costs", "Balance sheet", "Cash flow", "Outlook", "Notes"],
    sentences: [
      "Revenue grew 12 percent year over year, driven by the services segment.",
      "Operating costs remained flat despite higher energy prices in the fourth quarter.",
      "Net cash from operating activities reached 48.2 million.",
      "The board proposes a dividend of 1.40 per share.",
    ],
    table: ["Item", "2023", "2022", "Change"],
  },
  multicolumn_article: {
    title: "Robust Layout Analysis for Scanned Documents",
    headings: ["Abstract", "Introduction", "Related work", "Method", "Results", "Conclusion"],
    sentences: [
      "We propose a lightweight method that recovers reading order in two-column layouts.",
      "Experiments on three public datasets show consistent gains over the baseline.",
      "Errors concentrate around figures that interrupt the text flow.",
      "Code and models are released under an open license.",
    ],
    table: ["Dataset", "Pages", "F1", "Delta"],
  },
  scanned_form: {
    title: "Service Agreement",
    headings: ["Parties", "Services", "Fees", "Term", "Termination", "Signature"],
    sentences: [
      "This agreement is entered into by the parties named below.",
      "The provider shall deliver the services described in Appendix A.",
      "Fees are payable within thirty days of the invoice date.",
      "Either party may terminate with sixty days written notice.",
    ],
    table: ["Service", "Unit", "Rate", "Total"],
  },
  tabular_ledger: {
    title: "General Ledger, March",
    headings: ["Accounts payable", "Accounts receivable", "Payroll", "Assets", "Adjustments", "Summary"],
    sentences: [
      "Entries are posted in the period in which the transaction occurred.",
      "Reconciled balances are marked and signed off by the controller.",
      "Adjustments above the threshold require a second approval.",
      "Totals carry forward to the next period automatically.",
    ],
    table: ["Account", "Debit", "Credit", "Balance"],
  },
  mixed_text_image: {
    title: "Product Launch Deck",
    headings: ["Vision", "Customer", "Product", "Pricing", "Go to market", "Team"],
    sentences: [
      "Our customers spend hours each week cleaning up extracted data.",
      "The product turns any PDF into structured, verified output.",
      "Pricing scales with pages processed, with a generous free tier.",
      "Launch partners include three regional banks.",
    ],
    table: ["Plan", "Pages", "Price", "Support"],
  },
};

function tableRows(docType: DocType, r: () => number): string[][] {
  const header = TEXT[docType].table;
  const rows: string[][] = [header];
  const n = 4 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    rows.push(
      header.map((_, c) =>
        c === 0 ? `Row ${i + 1}` : (Math.round(r() * 9000 + 1000) / 10).toLocaleString("en-US"),
      ),
    );
  }
  return rows;
}

/** Generates a plausible DOM for every page with normalized bounding boxes. */
export function generateElements(seed: number, pageCount: number, docType: DocType): DocElement[] {
  const els: DocElement[] = [];
  const t = TEXT[docType];
  const columns = docType === "multicolumn_article";
  for (let page = 1; page <= pageCount; page++) {
    const r = seeded(seed, "layout", page);
    let n = 0;
    const add = (kind: DocElement["kind"], text: string, bbox: BBox, rows?: string[][]) => {
      n += 1;
      els.push({ id: `p${page}e${n}`, page, kind, text, bbox, rows });
    };
    add("header", `${t.title}`, [0.08, 0.035, 0.6, 0.018]);
    let y = 0.085;
    if (page === 1) {
      add("heading", t.title, [0.08, y, 0.62, 0.042]);
      y += 0.07;
    } else {
      add("heading", t.headings[(page - 2) % t.headings.length], [0.08, y, 0.42, 0.03]);
      y += 0.055;
    }
    const wantTable =
      (docType === "financial_report" || docType === "tabular_ledger" ? r() < 0.75 : r() < 0.3) && page !== 1;
    const wantFigure = (docType === "mixed_text_image" ? r() < 0.7 : r() < 0.15) && !wantTable;
    let blocks = 0;
    while (y < 0.84 && blocks < 7) {
      blocks += 1;
      const roll = r();
      if (wantTable && blocks === 2) {
        const rows = tableRows(docType, r);
        const h = 0.035 * rows.length;
        add("table", rows.map((row) => row.join(" | ")).join("\n"), [0.08, y, 0.84, h], rows);
        y += h + 0.03;
        continue;
      }
      if (wantFigure && blocks === 2) {
        const h = 0.2 + r() * 0.08;
        add("figure", "Figure: chart of key figures", [0.08, y, 0.84, h]);
        y += h + 0.03;
        continue;
      }
      if (roll < 0.15 && blocks > 2) {
        const h = 0.07;
        add("list", t.sentences.slice(0, 3).map((s) => `- ${s}`).join("\n"), [0.1, y, 0.7, h]);
        y += h + 0.025;
        continue;
      }
      const lines = 3 + Math.floor(r() * 4);
      const h = lines * 0.017;
      const text = Array.from({ length: columns && page !== 1 ? Math.ceil(lines / 2) : lines }, (_, i) =>
        t.sentences[(page + blocks + i) % t.sentences.length],
      ).join(" ");
      if (columns && page !== 1) {
        add("paragraph", text, [0.08, y, 0.4, h]);
        add("paragraph", t.sentences[(page + blocks + 2) % t.sentences.length], [0.52, y, 0.4, h]);
      } else {
        add("paragraph", text, [0.08, y, 0.84, h]);
      }
      y += h + 0.028;
      if (blocks === 3 && page > 1 && r() < 0.4 && y < 0.75) {
        add("heading", t.headings[(page + 2) % t.headings.length], [0.08, y, 0.36, 0.026]);
        y += 0.045;
      }
    }
    add("footer", `Page ${page}`, [0.08, 0.95, 0.12, 0.015]);
  }
  return els;
}

/* ------------------------------------------------------------------ */
/* Documents                                                           */
/* ------------------------------------------------------------------ */

export function createDoc(input: {
  name: string;
  sizeBytes: number;
  pageCount: number | null;
  source: Doc["source"];
  path?: string;
  folderId?: string | null;
  now: number;
  seed?: number;
}): Doc {
  const seed = input.seed ?? hashString(`${input.name}|${input.now}|${Math.random()}`);
  const profile = defaultProfile(input.name);
  return {
    id: newId("doc"),
    name: input.name,
    sizeBytes: input.sizeBytes,
    pageCount: input.pageCount,
    source: input.source,
    path: input.path,
    folderId: input.folderId ?? null,
    seed,
    createdAt: input.now,
    updatedAt: input.now,
    plan: planFromProfile(profile),
    planVersion: 1,
    run: null,
    pastRuns: [],
    issues: [],
    dirty: false,
    elements: input.pageCount ? generateElements(seed, input.pageCount, profile.docType) : [],
    pageJob: null,
  };
}
