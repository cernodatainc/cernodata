import * as React from "react";
import { hasFile, renderPage } from "@/core/files";
import { isScannedPage } from "@/core/mock";
import type { Doc, DocElement } from "@/core/types";
import { cn } from "@/lib/utils";

/** A4 portrait. */
export const PAGE_RATIO = 1.414;

/**
 * Renders one page. Uploaded PDFs are drawn with pdf.js; sample documents
 * (and uploads after a reload) are drawn from the mock DOM so overlays line up.
 * Children are positioned over the page in percent coordinates.
 */
export function PageView({
  doc,
  page,
  width,
  className,
  children,
  quality = "auto",
}: {
  doc: Doc;
  page: number;
  width: number;
  className?: string;
  children?: React.ReactNode;
  quality?: "auto" | "thumb";
}) {
  const real = hasFile(doc.id);
  const [src, setSrc] = React.useState<string | null>(null);

  React.useEffect(() => {
    setSrc(null);
    if (!real) return;
    let alive = true;
    renderPage(doc.id, page, quality === "thumb" ? 200 : width)
      ?.then((url) => alive && setSrc(url))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // Width is bucketed inside renderPage; re-render only on large changes.
  }, [doc.id, page, real, quality, width > 700, width > 200]);

  const dims = doc.pageDimensions?.[page];
  const ratio = dims && dims[0] > 0 && dims[1] > 0 ? dims[1] / dims[0] : PAGE_RATIO;
  const scanned = isScannedPage(doc, page);
  return (
    <div
      className={cn("relative overflow-hidden bg-white [container-type:inline-size]", className)}
      style={{ width, height: Math.round(width * ratio) }}
    >
      {real ? (
        src ? (
          <img src={src} alt={`Page ${page}`} className="absolute inset-0 size-full animate-fade-in object-contain" draggable={false} />
        ) : (
          <div className="absolute inset-0 bg-surface-muted" />
        )
      ) : (
        <SyntheticPage doc={doc} page={page} scanned={scanned} />
      )}
      {children}
    </div>
  );
}

function SyntheticPage({ doc, page, scanned }: { doc: Doc; page: number; scanned: boolean }) {
  const els = React.useMemo(() => doc.elements.filter((e) => e.page === page), [doc.elements, page]);
  return (
    <div
      className={cn("absolute inset-0", scanned && "bg-[#f3f1ec]")}
      style={scanned ? { transform: "rotate(-0.4deg) scale(1.01)" } : undefined}
      aria-hidden
    >
      {els.map((e) => (
        <SyntheticElement key={e.id} el={e} scanned={scanned} />
      ))}
    </div>
  );
}

const box = (e: DocElement): React.CSSProperties => ({
  left: `${e.bbox[0] * 100}%`,
  top: `${e.bbox[1] * 100}%`,
  width: `${e.bbox[2] * 100}%`,
  height: `${e.bbox[3] * 100}%`,
});

function SyntheticElement({ el, scanned }: { el: DocElement; scanned: boolean }) {
  const ink = scanned ? "text-[#4a4a48]" : "text-[#26292d]";
  const base = "absolute overflow-hidden leading-[1.35]";
  switch (el.kind) {
    case "header":
    case "footer":
      return (
        <div className={cn(base, "text-[1.5cqw] text-[#8a9097]")} style={box(el)}>
          {el.text}
        </div>
      );
    case "heading":
      return (
        <div
          className={cn(base, ink, "font-semibold leading-[1.15]")}
          style={{ ...box(el), fontSize: `${Math.min(4.2, el.bbox[3] * 75)}cqw` }}
        >
          {el.text}
        </div>
      );
    case "table":
      return (
        <div className={cn(base, ink, "border border-[#c9cdd2]")} style={box(el)}>
          <table className="size-full table-fixed border-collapse text-[1.45cqw]">
            <tbody>
              {(el.rows ?? []).map((row, r) => (
                <tr key={r} className={cn("border-b border-[#dde0e3]", r === 0 && "bg-[#eef0f2] font-semibold")}>
                  {row.map((cell, c) => (
                    <td key={c} className={cn("truncate px-[0.8cqw]", c > 0 && "text-right")}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "figure":
      return (
        <div className={cn(base, "flex items-end gap-[2%] border border-[#dde0e3] bg-[#f6f7f8] p-[3%]")} style={box(el)}>
          {[0.45, 0.7, 0.55, 0.85, 0.6, 0.95, 0.75].map((h, i) => (
            <div key={i} className="flex-1 bg-[#b9bfc6]" style={{ height: `${h * 100}%` }} />
          ))}
        </div>
      );
    case "list":
      return (
        <div className={cn(base, ink, "whitespace-pre-line text-[1.6cqw]")} style={box(el)}>
          {el.text}
        </div>
      );
    default:
      return (
        <div className={cn(base, ink, "text-justify text-[1.6cqw]")} style={box(el)}>
          {el.text}
        </div>
      );
  }
}

/** Positions an overlay box from a normalized bbox. */
export function bboxStyle(b: DocElement["bbox"], pad = 0.006): React.CSSProperties {
  return {
    left: `${(b[0] - pad) * 100}%`,
    top: `${(b[1] - pad) * 100}%`,
    width: `${(b[2] + pad * 2) * 100}%`,
    height: `${(b[3] + pad * 2) * 100}%`,
  };
}
