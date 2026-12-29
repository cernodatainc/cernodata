import { presetById } from "@/core/catalog";
import { averageScore } from "@/core/simulate";
import { bodyElements, toMarkdown } from "@/core/elements";
import type { Doc, DocElement } from "@/core/types";

function download(name: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const base = (doc: Doc) => doc.name.replace(/\.pdf$/i, "");
const body = (doc: Doc) => bodyElements(doc.elements);
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** hOCR with one ocr_page per page; boxes in a 1000 x 1414 page space. */
function toHocr(doc: Doc): string {
  const W = 1000;
  const H = 1414;
  const bbox = (e: DocElement) => {
    const [x, y, w, h] = e.bbox;
    return `bbox ${Math.round(x * W)} ${Math.round(y * H)} ${Math.round((x + w) * W)} ${Math.round((y + h) * H)}`;
  };
  const pages = Array.from({ length: doc.pageCount ?? 0 }, (_, i) => i + 1)
    .map((p) => {
      const els = doc.elements
        .filter((e) => e.page === p && e.text.trim())
        .map((e) => `    <p class="ocr_par" id="${e.id}" title="${bbox(e)}">${esc(e.text)}</p>`)
        .join("\n");
      return `  <div class="ocr_page" id="page_${p}" title="bbox 0 0 ${W} ${H}; ppageno ${p - 1}">\n${els}\n  </div>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>${esc(doc.name)}</title><meta name="ocr-system" content="cernodata"/></head>
<body>
${pages}
</body>
</html>
`;
}

/** A self-contained HTML viewer: page outlines with element boxes and the issue list. */
function toViewer(doc: Doc): string {
  const run = doc.run;
  const pages = Array.from({ length: doc.pageCount ?? 0 }, (_, i) => i + 1);
  const issueByEl = new Map(doc.issues.filter((i) => i.status === "open" && i.elementId).map((i) => [i.elementId!, i]));
  const page = (p: number) => {
    const pr = run?.pages[p - 1];
    const boxes = doc.elements
      .filter((e) => e.page === p)
      .map((e) => {
        const [x, y, w, h] = e.bbox;
        const issue = issueByEl.get(e.id);
        const cls = issue ? (issue.severity === "error" ? "box err" : "box warn") : "box";
        const tip = esc(`${e.kind}: ${e.text.slice(0, 160)}${issue ? ` | ${issue.title}` : ""}`);
        return `<div class="${cls}" title="${tip}" style="left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%"><span>${esc(e.text.slice(0, 220))}</span></div>`;
      })
      .join("");
    const score = pr?.score != null ? `${Math.round(pr.score * 100)}%` : "-";
    return `<section><header>Page ${p}<b>${score}${pr?.presetId ? ` / ${esc(presetById(pr.presetId).name)}` : ""}</b></header><div class="page">${boxes}</div></section>`;
  };
  const issues = doc.issues
    .map((i) => `<li class="${i.status}"><b>${esc(i.title)}</b> <small>Page ${i.page} / ${i.status}</small><p>${esc(i.why)}</p></li>`)
    .join("");
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(doc.name)} - cernodata viewer</title>
<style>
body{margin:0;font:13px/1.45 system-ui,sans-serif;color:#1f2328;background:#f6f7f8;display:flex;height:100vh}
main{flex:1;overflow:auto;padding:32px;display:flex;flex-direction:column;align-items:center;gap:28px}
aside{width:360px;border-left:1px solid #e3e5e8;background:#fff;overflow:auto;padding:20px}
h1{font-size:15px;margin:0 0 4px}aside p{margin:2px 0;color:#59636e}
section header{display:flex;justify-content:space-between;color:#59636e;font-size:12px;margin-bottom:6px}
.page{position:relative;width:720px;aspect-ratio:1/1.414;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.08)}
.box{position:absolute;overflow:hidden;font-size:9px;line-height:1.3;color:#59636e;outline:1px solid rgba(0,0,0,.08)}
.box:hover{outline:2px solid #0d99ff;z-index:2}.box span{display:block;padding:1px 2px}
.err{outline:2px solid #cf222e;background:rgba(207,34,46,.06)}.warn{outline:2px solid #bf8700;background:rgba(191,135,0,.06)}
ul{list-style:none;padding:0;margin:16px 0 0}li{border:1px solid #e3e5e8;border-radius:6px;padding:10px;margin-bottom:8px}
li small{color:#8c959f}li p{margin:4px 0 0}li.ignored,li.resolved{opacity:.55}
</style></head><body>
<main>${pages.map(page).join("")}</main>
<aside><h1>${esc(doc.name)}</h1><p>${run ? `Confidence ${Math.round(averageScore(run) * 100)}%, target ${Math.round(doc.plan.targetConfidence * 100)}%` : "Not parsed yet"}</p>
<p>${doc.pageCount} pages / ${doc.elements.length} elements / ${doc.issues.filter((i) => i.status === "open").length} open issues</p>
<ul>${issues || "<li>No issues.</li>"}</ul></aside>
</body></html>
`;
}

export type ExportFormat = "json" | "markdown" | "text" | "hocr" | "viewer";

export function exportDoc(doc: Doc, format: ExportFormat): void {
  const run = doc.run;
  if (format === "json") {
    const data = {
      document: doc.name,
      pages: doc.pageCount,
      confidence: run ? Number(averageScore(run).toFixed(3)) : null,
      target: doc.plan.targetConfidence,
      pagesDetail: run?.pages.map((p) => ({
        page: p.page,
        status: p.status,
        score: p.score,
        preset: p.presetId ? presetById(p.presetId).id : null,
        elements: doc.elements
          .filter((e) => e.page === p.page)
          .map((e) => ({ id: e.id, type: e.kind, text: e.text, bbox: e.bbox, ...(e.rows ? { rows: e.rows } : {}) })),
      })),
      issues: doc.issues.map(({ id, page, severity, title, why, status }) => ({ id, page, severity, title, why, status })),
    };
    download(`${base(doc)}.json`, JSON.stringify(data, null, 2), "application/json");
  } else if (format === "markdown") {
    download(`${base(doc)}.md`, body(doc).map(toMarkdown).join("\n\n") + "\n", "text/markdown");
  } else if (format === "hocr") {
    download(`${base(doc)}.hocr`, toHocr(doc), "text/html");
  } else if (format === "viewer") {
    download(`${base(doc)}_interactive_viewer.html`, toViewer(doc), "text/html");
  } else {
    download(`${base(doc)}.txt`, body(doc).map((e) => e.text).join("\n\n") + "\n", "text/plain");
  }
}
