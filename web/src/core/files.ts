/**
 * In-memory registry of uploaded files and pdf.js page rendering.
 * Files are keyed by document id, never by name or position, so a newly
 * added or renamed document can never show another document's pages.
 * Files are not persisted: after a reload, uploads fall back to mock pages.
 */
import type { PDFDocumentProxy } from "pdfjs-dist";

const files = new Map<string, File>();
const pdfs = new Map<string, Promise<PDFDocumentProxy>>();
const renders = new Map<string, Promise<string>>();

type PdfJs = typeof import("pdfjs-dist");
let pdfjsPromise: Promise<PdfJs> | null = null;

function loadPdfJs(): Promise<PdfJs> {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    ]).then(([lib, worker]) => {
      lib.GlobalWorkerOptions.workerSrc = worker.default;
      return lib;
    });
  }
  return pdfjsPromise;
}

export function registerFile(docId: string, file: File): void {
  files.set(docId, file);
}

export function forgetFile(docId: string): void {
  files.delete(docId);
  const pdf = pdfs.get(docId);
  pdfs.delete(docId);
  pdf?.then((d) => d.loadingTask.destroy()).catch(() => undefined);
  for (const key of [...renders.keys()]) if (key.startsWith(`${docId}|`)) renders.delete(key);
}

export const hasFile = (docId: string): boolean => files.has(docId);

function openPdf(docId: string): Promise<PDFDocumentProxy> | null {
  const file = files.get(docId);
  if (!file) return null;
  let p = pdfs.get(docId);
  if (!p) {
    p = Promise.all([loadPdfJs(), file.arrayBuffer()]).then(([lib, buf]) =>
      lib.getDocument({ data: new Uint8Array(buf) }).promise,
    );
    pdfs.set(docId, p);
  }
  return p;
}

export async function readPageCount(docId: string): Promise<number> {
  const p = openPdf(docId);
  if (!p) throw new Error("File not registered.");
  return (await p).numPages;
}

/** Renders a page to a data URL at the given CSS width. Cached per doc, page and width bucket. */
export function renderPage(docId: string, page: number, width: number): Promise<string> | null {
  const p = openPdf(docId);
  if (!p) return null;
  const bucket = width <= 200 ? 200 : width <= 700 ? 700 : 1400;
  const key = `${docId}|${page}|${bucket}`;
  let r = renders.get(key);
  if (!r) {
    r = p.then(async (pdf) => {
      const pg = await pdf.getPage(page);
      const base = pg.getViewport({ scale: 1 });
      const scale = (bucket * Math.min(window.devicePixelRatio || 1, 2)) / base.width;
      const vp = pg.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(vp.width);
      canvas.height = Math.ceil(vp.height);
      await pg.render({ canvas, viewport: vp }).promise;
      return canvas.toDataURL("image/png");
    });
    r.catch(() => renders.delete(key));
    renders.set(key, r);
  }
  return r;
}
