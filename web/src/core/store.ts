/**
 * Application store. Every action takes an explicit document id and reads the
 * latest state of that document at the moment it runs, so timers and async
 * work can never write into the wrong document.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { forgetFile, readPageCount, registerFile } from "./files";
import {
  addDocuments,
  calculateScores,
  forgetDocument,
  getConfig,
  getFileRunMappings,
  getPresets,
  getProgress,
  getRunsGrid,
  getViewerData,
  loadRun,
  parseSectionOcr,
  runTestSuiteCheck,
  saveDom,
  savePreset,
  startPipelineRun,
  testPreset,
  unforgetDocument,
  verifyLayers,
  type ApiRunsGrid,
  type ApiTestPresetResponse,
} from "@/api/client";
import { normalizeDocPath, toCatalog, toDocs } from "@/api/map";
import {
  applyProgressToDoc,
  applyViewerDataToDoc,
  resolveSectionOcrEngine,
  toBackendDom,
  toCustomPresetPayload,
  toPlannerCriteria,
  toRunPayload,
  toTestSuiteCheckPayload,
} from "@/api/pipelineMap";
import { setBackendCatalog, setCustomPresets, USE_CASES } from "./catalog";
import { fixOverlaps } from "./elements";
import { createDoc, generateElements, hashString, newId, planFromProfile } from "./mock";
import {
  autoFixIssue,
  cancelPageJob,
  finishPageJob,
  finishSectionJob,
  reevaluate,
  restoreRun,
  resumeRun,
  retryWithPreset,
  startPageJob,
  startRun,
  stopRun,
  tick,
} from "./simulate";
import { buildSamples } from "./samples";
import type { Doc, DocElement, Expectation, Folder, Plan, Preset, Profile, UseCase } from "./types";

export const TICK_MS = 650;
export const PAGE_JOB_MS = 1600;

interface State {
  docs: Record<string, Doc>;
  order: string[];
  folders: Record<string, Folder>;
  folderOrder: string[];
  customPresets: Preset[];
  /** Where presets, weights and checks come from. Not persisted. */
  catalogSource: "built-in" | "backend";
  /** Where documents come from. Not persisted. */
  docsSource: "mock" | "backend";
  hintsOff: boolean;
  dismissedHints: string[];
  /** Element snapshots for undo and redo, per document. Not persisted. */
  undo: Record<string, { past: DocElement[][]; future: DocElement[][] }>;
}

interface Actions {
  /** Loads the catalog from the backend; keeps the built-in one when it is not reachable. */
  loadCatalog: () => Promise<void>;
  /** Loads documents and run summaries from the backend; keeps mock docs when it is not reachable. */
  loadDocuments: () => Promise<void>;
  /** Loads full DOM, violations, and page dimensions from GET /api/viewer_data. */
  loadViewerData: (id: string, outputDir?: string) => Promise<void>;
  /** Loads historical runs comparison grid from GET /api/runs_grid. */
  loadRunsGrid: (id: string) => Promise<ApiRunsGrid | null>;
  /** Re-runs verification layers on the backend via POST /api/verify_layers. */
  verifyDocument: (id: string) => Promise<void>;
  /** Tests a custom preset draft via POST /api/presets/test. */
  testCustomPreset: (preset: Preset) => Promise<ApiTestPresetResponse>;
  /** Evaluates document expectations via POST /api/test_suite_check. */
  checkExpectations: (id: string) => Promise<void>;
  addUpload: (file: File, folderId?: string | null) => string;
  addPath: (path: string, folderId?: string | null) => string | null;
  addCustomPreset: (preset: Preset) => void;
  removeCustomPreset: (presetId: string) => void;
  setUseCase: (id: string, useCase: UseCase) => void;
  setReuseResults: (id: string, on: boolean) => void;
  makePrimary: (id: string, presetId: string) => void;
  copyPlanFrom: (id: string, sourceId: string) => void;
  setLanguageAndRescore: (id: string, language: string) => void;
  editElements: (id: string, fn: (els: DocElement[]) => DocElement[]) => void;
  undoEdit: (id: string) => void;
  redoEdit: (id: string) => void;
  saveAnnotations: (id: string) => void;
  revertToRaw: (id: string) => void;
  ocrSection: (id: string, elementId: string, presetId: string, straighten: boolean) => void;
  restoreRun: (id: string, runId: string) => void;
  autoFix: (id: string, issueId: string) => void;
  dismissHint: (key: string) => void;
  setHintsOff: (off: boolean) => void;
  createFolder: (name: string) => string;
  renameFolder: (folderId: string, name: string) => void;
  removeFolder: (folderId: string) => void;
  moveDoc: (id: string, folderId: string | null) => void;
  discardPlanChanges: (id: string) => void;
  removeDoc: (id: string) => Doc | null;
  restoreDoc: (doc: Doc) => void;
  updateProfile: (id: string, patch: Partial<Profile>) => void;
  movePreset: (id: string, presetId: string, delta: -1 | 1) => void;
  togglePreset: (id: string, presetId: string) => void;
  resetRanking: (id: string) => void;
  setTarget: (id: string, target: number) => void;
  toggleCheck: (id: string, checkId: string) => void;
  addExpectation: (id: string, exp: Omit<Expectation, "id">) => void;
  removeExpectation: (id: string, expId: string) => void;
  start: (id: string) => void;
  stop: (id: string) => void;
  resume: (id: string) => void;
  /** Without `pages`, retries every page that has not passed. */
  retry: (id: string, presetId: string, pages?: number[]) => void;
  step: (id: string) => void;
  rerunPage: (id: string, page: number, presetId: string, boost?: number) => void;
  cancelPageJob: (id: string) => void;
  setIssueStatus: (id: string, issueId: string, status: "open" | "ignored") => void;
  resetDemo: () => void;
}

export type Store = State & Actions;

const timers = new Map<string, ReturnType<typeof setInterval>>();
const pollTimers = new Map<string, ReturnType<typeof setTimeout>>();
const jobTimers = new Map<string, ReturnType<typeof setTimeout>>();
const ocrControllers = new Map<string, AbortController>();
const runTokens = new Map<string, number>();
const profileTokens = new Map<string, number>();

function nextToken(map: Map<string, number>, id: string): number {
  const token = (map.get(id) ?? 0) + 1;
  map.set(id, token);
  return token;
}

function stopTicking(id: string): void {
  const t = timers.get(id);
  if (t) {
    clearInterval(t);
  }
  timers.delete(id);
  const p = pollTimers.get(id);
  if (p) {
    clearTimeout(p);
  }
  pollTimers.delete(id);
}

function stopJob(id: string): void {
  const t = jobTimers.get(id);
  if (t) {
    clearTimeout(t);
  }
  jobTimers.delete(id);
  const ctrl = ocrControllers.get(id);
  if (ctrl) {
    ctrl.abort();
  }
  ocrControllers.delete(id);
}

/** Fallback for environments without localStorage (tests). */
function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  };
}

function initialState(): Omit<State, "catalogSource" | "docsSource"> {
  const samples = buildSamples(Date.now());
  return {
    docs: Object.fromEntries(samples.map((d) => [d.id, d])),
    order: samples.map((d) => d.id),
    folders: {},
    folderOrder: [],
    customPresets: [],
    hintsOff: true,
    dismissedHints: [],
    undo: {},
  };
}

const MAX_UNDO = 50;

export const useStore = create<Store>()(
  persist(
    (set, get) => {
      /** Applies `fn` to the latest version of one document. */
      const update = (id: string, fn: (d: Doc) => Doc): void => {
        const d = get().docs[id];
        if (!d) return;
        const next = fn(d);
        if (next !== d) set((s) => ({ docs: { ...s.docs, [id]: next } }));
      };

      /** Plan edits are refused while a run is in progress. */
      const editPlan = (id: string, fn: (p: Plan, d: Doc) => Plan): void =>
        update(id, (d) => {
          if (d.run?.status === "running") return d;
          return { ...d, plan: fn(d.plan, d), planVersion: d.planVersion + 1, updatedAt: Date.now() };
        });

      const ensureTicking = (id: string): void => {
        if (timers.has(id)) return;
        timers.set(
          id,
          setInterval(() => {
            const d = get().docs[id];
            if (!d || d.run?.status !== "running") {
              stopTicking(id);
              return;
            }
            get().step(id);
          }, TICK_MS),
        );
      };

      return {
        ...initialState(),
        catalogSource: "built-in",
        docsSource: "mock",

        loadCatalog: async () => {
          try {
            const [config, presets] = await Promise.all([getConfig(), getPresets()]);
            setBackendCatalog(toCatalog(config, presets));
            set({ catalogSource: "backend" });
          } catch (e) {
            console.info("[INFO] Backend catalog not reachable, using built-in values:", e);
          }
        },

        loadDocuments: async () => {
          try {
            const mappings = await getFileRunMappings();
            if (!Array.isArray(mappings?.all_mappings)) {
              throw new Error("Unexpected /api/file_run_mappings response shape");
            }
            const next = toDocs(mappings, get().docsSource === "backend" ? get().docs : {}, Date.now());
            set({ docs: next.docs, order: next.order, docsSource: "backend" });
          } catch (e) {
            console.info("[INFO] Backend documents not reachable, using mock documents:", e);
          }
        },

        loadViewerData: async (id, outputDir) => {
          const doc = get().docs[id];
          const targetDir = outputDir ?? doc?.outputDir ?? doc?.run?.id;
          if (!doc || !targetDir) {
            return;
          }
          try {
            const data = await getViewerData(targetDir);
            const resolvedDir = data.outputDir ?? data.output_dir ?? targetDir;
            update(id, (d) =>
              applyViewerDataToDoc(d, { ...data, outputDir: resolvedDir, output_dir: resolvedDir }, Date.now()),
            );
          } catch (e) {
            console.error("[ERROR] Failed to load viewer data for", targetDir, e);
          }
        },

        loadRunsGrid: async (id) => {
          const doc = get().docs[id];
          if (!doc) {
            return null;
          }
          try {
            return await getRunsGrid(doc.name);
          } catch (e) {
            console.error("[ERROR] Failed to load runs grid for", doc.name, e);
            return null;
          }
        },

        verifyDocument: async (id) => {
          const doc = get().docs[id];
          if (!doc || !doc.outputDir) {
            return;
          }
          const layers: string[] = [];
          for (const check of doc.plan.checks) {
            if (check.enabled) {
              layers.push(check.id);
            }
          }
          try {
            const res = await verifyLayers({
              output_dir: doc.outputDir,
              verification_layers: layers,
              language: doc.plan.profile.language,
              target_threshold: doc.plan.targetConfidence,
            });
            const verified = res.result;
            const violations = verified?.violations ?? res.violations;
            const outDir = verified?.output_dir ?? res.output_dir;
            update(id, (d) => {
              const fallbackPreset = d.run?.attempts[0]?.presetId ?? d.plan.presetOrder[0];
              const decision =
                res.decision ??
                (verified
                  ? {
                      chosen_preset: fallbackPreset,
                      overall_confidence: verified.overall_confidence,
                      per_page_confidence: verified.per_page_confidence,
                      selected_layers: verified.selected_layers,
                      layer_scores: verified.layer_scores,
                      status: verified.status,
                      is_accepted: verified.is_accepted,
                    }
                  : undefined);
              return applyViewerDataToDoc(
                d,
                {
                  dom: d.backendDom ?? undefined,
                  violations,
                  decision,
                  output_dir: outDir ?? d.outputDir,
                },
                Date.now(),
              );
            });
          } catch (e) {
            console.error("[ERROR] Failed to verify layers for", doc.outputDir, e);
          }
        },

        testCustomPreset: (preset) => testPreset(toCustomPresetPayload(preset)),

        checkExpectations: async (id) => {
          const doc = get().docs[id];
          if (!doc || !doc.run) {
            return;
          }
          try {
            if (doc.outputDir) {
              await loadRun(doc.outputDir);
            }
            const res = await runTestSuiteCheck(toTestSuiteCheckPayload(doc.plan.expectations));
            const mapped = res.results.map((r, i) => ({
              expectationId: String(r.id ?? doc.plan.expectations[i]?.id ?? `exp_${i}`),
              passed: Boolean(r.passed),
              detail: String(r.detail ?? r.message ?? ""),
            }));
            update(id, (d) => (d.run ? { ...d, run: { ...d.run, expectations: mapped } } : d));
          } catch (e) {
            console.error("[ERROR] Failed to run test suite check for", doc.name, e);
          }
        },

        addUpload: (file, folderId = null) => {
          const folder = folderId && get().folders[folderId] ? folderId : null;
          const doc = createDoc({ name: file.name, sizeBytes: file.size, pageCount: null, source: "upload", folderId: folder, now: Date.now() });
          registerFile(doc.id, file);
          set((s) => ({ docs: { ...s.docs, [doc.id]: doc }, order: [doc.id, ...s.order] }));
          readPageCount(doc.id)
            .then((n) => n)
            .catch(() => 1 + (doc.seed % 8))
            .then((n) =>
              update(doc.id, (d) => ({
                ...d,
                pageCount: n,
                elements: generateElements(d.seed, n, d.plan.profile.docType),
              })),
            );
          return doc.id;
        },

        addPath: (path, folderId = null) => {
          const clean = normalizeDocPath(path);
          if (!clean.toLowerCase().endsWith(".pdf")) {
            return null;
          }
          const name = clean.split("/").pop() || clean;
          const seed = hashString(clean);
          const pages = 2 + (seed % 9);
          const folder = folderId && get().folders[folderId] ? folderId : null;
          const doc: Doc = {
            ...createDoc({ name, sizeBytes: pages * 170_000, pageCount: pages, source: "path", path: clean, folderId: folder, now: Date.now(), seed }),
            id: clean,
          };
          set((s) => ({
            docs: { ...s.docs, [clean]: doc },
            order: [clean, ...s.order.filter((x) => x !== clean)],
          }));
          if (get().docsSource === "backend") {
            void addDocuments([clean])
              .then((res) => {
                if (Array.isArray(res?.file_run_mappings?.all_mappings)) {
                  const next = toDocs(res.file_run_mappings, get().docs, Date.now());
                  set({ docs: next.docs, order: next.order });
                }
              })
              .catch((e) => {
                console.error("[ERROR] Failed to register document path on backend:", clean, e);
              });
          }
          return clean;
        },

        addCustomPreset: (preset) => {
          const list = [...get().customPresets.filter((p) => p.id !== preset.id), preset];
          setCustomPresets(list);
          set({ customPresets: list });
          if (get().docsSource === "backend" && preset.custom) {
            void savePreset(toCustomPresetPayload(preset)).catch((e) => {
              console.error("[ERROR] Failed to save custom preset on backend:", preset.id, e);
            });
          }
        },

        removeCustomPreset: (presetId) => {
          const list = get().customPresets.filter((p) => p.id !== presetId);
          setCustomPresets(list);
          set((s) => ({
            customPresets: list,
            docs: Object.fromEntries(
              Object.entries(s.docs).map(([k, d]) => {
                if (!d.plan.presetOrder.includes(presetId) || d.plan.presetOrder.length === 1) return [k, d];
                return [k, { ...d, plan: { ...d.plan, presetOrder: d.plan.presetOrder.filter((x) => x !== presetId) }, planVersion: d.planVersion + 1 }];
              }),
            ),
          }));
        },

        setUseCase: (id, useCase) =>
          editPlan(id, (p) => {
            const target = USE_CASES.find((u) => u.id === useCase)?.target ?? p.targetConfidence;
            const checks = useCase === "audit" ? p.checks.map((c) => ({ ...c, enabled: true })) : p.checks;
            return { ...p, useCase, targetConfidence: target, checks };
          }),

        setReuseResults: (id, on) => editPlan(id, (p) => ({ ...p, reuseResults: on })),

        makePrimary: (id, presetId) =>
          editPlan(id, (p) =>
            p.presetOrder.includes(presetId)
              ? { ...p, presetOrder: [presetId, ...p.presetOrder.filter((x) => x !== presetId)], customOrder: true }
              : p,
          ),

        copyPlanFrom: (id, sourceId) => {
          const src = get().docs[sourceId];
          if (!src || sourceId === id) return;
          editPlan(id, () => ({
            ...src.plan,
            expectations: src.plan.expectations.map((e) => ({ ...e, id: newId("exp") })),
          }));
        },

        setLanguageAndRescore: (id, language) =>
          update(id, (d) => {
            if (d.run?.status !== "completed") return d;
            const changed: Doc = { ...d, plan: { ...d.plan, profile: { ...d.plan.profile, language } }, planVersion: d.planVersion + 1 };
            return reevaluate(changed, Date.now());
          }),

        editElements: (id, fn) => {
          const d = get().docs[id];
          if (!d) return;
          const next = fn(d.elements);
          if (next === d.elements) return;
          const h = get().undo[id] ?? { past: [], future: [] };
          set((s) => ({
            docs: { ...s.docs, [id]: { ...d, elements: next, dirty: true, updatedAt: Date.now() } },
            undo: { ...s.undo, [id]: { past: [...h.past, d.elements].slice(-MAX_UNDO), future: [] } },
          }));
        },

        undoEdit: (id) => {
          const d = get().docs[id];
          const h = get().undo[id];
          if (!d || !h?.past.length) return;
          const prev = h.past[h.past.length - 1];
          set((s) => ({
            docs: { ...s.docs, [id]: { ...d, elements: prev, dirty: true } },
            undo: { ...s.undo, [id]: { past: h.past.slice(0, -1), future: [d.elements, ...h.future] } },
          }));
        },

        redoEdit: (id) => {
          const d = get().docs[id];
          const h = get().undo[id];
          if (!d || !h?.future.length) return;
          const [next, ...rest] = h.future;
          set((s) => ({
            docs: { ...s.docs, [id]: { ...d, elements: next, dirty: true } },
            undo: { ...s.undo, [id]: { past: [...h.past, d.elements], future: rest } },
          }));
        },

        saveAnnotations: (id) => {
          const d = get().docs[id];
          if (!d) {
            return;
          }
          const isBackendSave = get().docsSource === "backend" && Boolean(d.outputDir);
          if (!isBackendSave) {
            update(id, (doc) => ({ ...doc, dirty: false }));
            return;
          }
          const savedDom = toBackendDom(d);
          const targetOutDir = d.outputDir!;
          update(id, (doc) => ({ ...doc, dirty: false, backendDom: savedDom }));
          void saveDom({
            output_dir: targetOutDir,
            dom: savedDom,
          }).catch((e) => {
            console.error("[ERROR] Failed to save DOM on backend:", targetOutDir, e);
            update(id, (doc) => ({ ...doc, dirty: true }));
          });
        },

        revertToRaw: (id) => {
          const d = get().docs[id];
          if (!d?.pageCount) return;
          get().editElements(id, () => generateElements(d.seed, d.pageCount!, d.plan.profile.docType));
        },

        ocrSection: (id, elementId, presetId, straighten) => {
          const d = get().docs[id];
          const el = d?.elements.find((e) => e.id === elementId);
          if (!d || !el || d.pageJob || jobTimers.has(id) || ocrControllers.has(id)) {
            return;
          }
          const startedAt = Date.now();
          update(id, (doc) => ({ ...doc, pageJob: { page: el.page, presetId, startedAt, elementId } }));
          if (get().docsSource === "backend" && d.path) {
            const pageDim = d.pageDimensions?.[el.page] ?? [595.28, 841.89];
            const [pageW, pageH] = pageDim;
            const bbox = {
              x0: el.bbox[0] * pageW,
              y0: el.bbox[1] * pageH,
              x1: (el.bbox[0] + el.bbox[2]) * pageW,
              y1: (el.bbox[1] + el.bbox[3]) * pageH,
            };
            const controller = new AbortController();
            ocrControllers.set(id, controller);
            const engine = resolveSectionOcrEngine(presetId, get().customPresets);
            // TODO(section_ocr): forward `straighten` once /api/parse_section_ocr supports crop deskewing.
            void parseSectionOcr(
              {
                pdf_path: d.path,
                page: el.page,
                bbox,
                node_id: elementId,
                language: d.plan.profile.language,
                engine,
              },
              controller.signal,
            )
              .then((res) => {
                if (ocrControllers.get(id) === controller) {
                  ocrControllers.delete(id);
                }
                const before = get().docs[id];
                const isStillActive = !controller.signal.aborted && before?.pageJob?.startedAt === startedAt;
                if (!before || !isStillActive) {
                  return;
                }
                const text = String(res.best_result?.text ?? res.text ?? "");
                const h = get().undo[id] ?? { past: [], future: [] };
                update(id, (doc) => ({
                  ...doc,
                  pageJob: null,
                  dirty: true,
                  elements: doc.elements.map((item) =>
                    item.id === elementId ? { ...item, text: text || item.text, edited: true } : item,
                  ),
                }));
                set((s) => ({ undo: { ...s.undo, [id]: { past: [...h.past, before.elements].slice(-MAX_UNDO), future: [] } } }));
              })
              .catch((e) => {
                if (ocrControllers.get(id) === controller) {
                  ocrControllers.delete(id);
                }
                if (controller.signal.aborted) {
                  return;
                }
                console.error("[ERROR] Section OCR failed for", elementId, e);
                update(id, (doc) => (doc.pageJob?.startedAt === startedAt ? { ...doc, pageJob: null } : doc));
              });
            return;
          }
          jobTimers.set(
            id,
            setTimeout(() => {
              jobTimers.delete(id);
              const before = get().docs[id];
              if (!before) {
                return;
              }
              const h = get().undo[id] ?? { past: [], future: [] };
              update(id, (doc) => finishSectionJob(doc, Date.now(), straighten));
              set((s) => ({ undo: { ...s.undo, [id]: { past: [...h.past, before.elements].slice(-MAX_UNDO), future: [] } } }));
            }, PAGE_JOB_MS),
          );
        },

        restoreRun: (id, runId) => update(id, (d) => restoreRun(d, runId, Date.now())),

        autoFix: (id, issueId) => {
          const d = get().docs[id];
          const issue = d?.issues.find((i) => i.id === issueId);
          if (!d || !issue) return;
          if (issue.checkId === "geometry") get().editElements(id, (els) => fixOverlaps(els, issue.page).elements);
          update(id, (doc) => autoFixIssue(doc, issueId, Date.now()));
        },

        dismissHint: (key) => set((s) => ({ dismissedHints: [...new Set([...s.dismissedHints, key])] })),

        setHintsOff: (off) => set({ hintsOff: off }),

        createFolder: (name) => {
          const folder: Folder = { id: newId("fld"), name: name.trim() || "Untitled folder", createdAt: Date.now() };
          set((s) => ({ folders: { ...s.folders, [folder.id]: folder }, folderOrder: [folder.id, ...s.folderOrder] }));
          return folder.id;
        },

        renameFolder: (folderId, name) => {
          const f = get().folders[folderId];
          const clean = name.trim();
          if (!f || !clean) return;
          set((s) => ({ folders: { ...s.folders, [folderId]: { ...f, name: clean } } }));
        },

        removeFolder: (folderId) =>
          set((s) => {
            const folders = { ...s.folders };
            delete folders[folderId];
            const docs = Object.fromEntries(
              Object.entries(s.docs).map(([k, d]) => [k, d.folderId === folderId ? { ...d, folderId: null } : d]),
            );
            return { folders, folderOrder: s.folderOrder.filter((x) => x !== folderId), docs };
          }),

        moveDoc: (id, folderId) => update(id, (d) => ({ ...d, folderId: folderId && get().folders[folderId] ? folderId : null })),

        discardPlanChanges: (id) =>
          update(id, (d) => {
            const snap = d.run?.planSnapshot;
            if (!snap || d.run?.status === "running") return d;
            return { ...d, plan: snap, planVersion: d.run!.planVersion, updatedAt: Date.now() };
          }),

        removeDoc: (id) => {
          const d = get().docs[id];
          if (!d) {
            return null;
          }
          nextToken(runTokens, id);
          nextToken(profileTokens, id);
          stopTicking(id);
          stopJob(id);
          forgetFile(id);
          set((s) => {
            const docs = { ...s.docs };
            delete docs[id];
            return { docs, order: s.order.filter((x) => x !== id) };
          });
          const running = d.run?.status === "running";
          if (get().docsSource === "backend" && d.path) {
            void forgetDocument(d.path).catch((e) => {
              console.error("[ERROR] Failed to forget document on backend:", d.path, e);
            });
          }
          return running ? stopRun(d, Date.now(), "Stopped because the document was removed") : d;
        },

        restoreDoc: (doc) => {
          set((s) => ({ docs: { ...s.docs, [doc.id]: { ...doc, pageJob: null } }, order: [doc.id, ...s.order.filter((x) => x !== doc.id)] }));
          if (get().docsSource === "backend" && doc.path) {
            void unforgetDocument(doc.path).catch((e) => {
              console.error("[ERROR] Failed to unforget document on backend:", doc.path, e);
            });
          }
        },

        updateProfile: (id, patch) => {
          editPlan(id, (p) => {
            const profile = { ...p.profile, ...patch };
            const fresh = planFromProfile(profile, p);
            if (!p.customOrder) {
              return fresh;
            }
            const allowed = new Set(fresh.presetOrder);
            const kept = p.presetOrder.filter((x) => allowed.has(x));
            return { ...fresh, presetOrder: kept.length ? kept : fresh.presetOrder, customOrder: kept.length > 0 };
          });
          if (get().docsSource === "backend") {
            const doc = get().docs[id];
            if (doc && !doc.plan.customOrder) {
              const token = nextToken(profileTokens, id);
              void calculateScores(toPlannerCriteria(doc.plan.profile))
                .then((res) => {
                  if (profileTokens.get(id) !== token) {
                    return;
                  }
                  const suggested = res.suggested_order;
                  if (!Array.isArray(suggested) || suggested.length === 0) {
                    return;
                  }
                  const nextWhy: Record<string, string> = {};
                  for (const presetId of suggested) {
                    const score = res.scores?.[presetId];
                    if (typeof score === "number") {
                      nextWhy[presetId] = `Backend score ${Math.round(score * 100)}%`;
                    }
                  }
                  update(id, (d) =>
                    d.plan.customOrder
                      ? d
                      : {
                          ...d,
                          plan: {
                            ...d.plan,
                            presetOrder: suggested,
                            presetWhy: { ...d.plan.presetWhy, ...nextWhy },
                          },
                        },
                  );
                })
                .catch((e) => {
                  if (profileTokens.get(id) === token) {
                    console.error("[ERROR] Failed to calculate scores on backend:", e);
                  }
                });
            }
          }
        },

        movePreset: (id, presetId, delta) =>
          editPlan(id, (p) => {
            const order = [...p.presetOrder];
            const i = order.indexOf(presetId);
            const j = i + delta;
            if (i < 0 || j < 0 || j >= order.length) return p;
            [order[i], order[j]] = [order[j], order[i]];
            return { ...p, presetOrder: order, customOrder: true };
          }),

        togglePreset: (id, presetId) =>
          editPlan(id, (p) => {
            const included = p.presetOrder.includes(presetId);
            if (included && p.presetOrder.length === 1) return p;
            const presetOrder = included ? p.presetOrder.filter((x) => x !== presetId) : [...p.presetOrder, presetId];
            return { ...p, presetOrder, customOrder: true };
          }),

        resetRanking: (id) => editPlan(id, (p) => planFromProfile(p.profile, p)),

        setTarget: (id, target) => editPlan(id, (p) => ({ ...p, targetConfidence: target })),

        toggleCheck: (id, checkId) =>
          editPlan(id, (p) => {
            const enabled = p.checks.filter((c) => c.enabled);
            return {
              ...p,
              checks: p.checks.map((c) =>
                c.id === checkId && !(c.enabled && enabled.length === 1) ? { ...c, enabled: !c.enabled } : c,
              ),
            };
          }),

        addExpectation: (id, exp) =>
          editPlan(id, (p) => ({
            ...p,
            expectations: [...p.expectations, { ...exp, id: `exp_${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}` }],
          })),

        removeExpectation: (id, expId) =>
          editPlan(id, (p) => ({ ...p, expectations: p.expectations.filter((e) => e.id !== expId) })),

        start: (id) => {
          const d = get().docs[id];
          if (!d || !d.pageCount || d.run?.status === "running") {
            return;
          }
          stopJob(id);
          if (get().docsSource === "backend" && d.path) {
            stopTicking(id);
            const token = nextToken(runTokens, id);
            const now = Date.now();
            const runningDoc = startRun(d, now);
            const runningAttempt = runningDoc.run?.attempts[0];
            update(id, () => ({
              ...runningDoc,
              run: runningDoc.run
                ? {
                    ...runningDoc.run,
                    status: "running",
                    attempts: runningAttempt ? [{ ...runningAttempt, cursor: 0, reason: "Starting backend run..." }] : [],
                    log: [{ t: now, level: "info", text: `[START] Submitting '${d.path}' to backend pipeline...` }],
                  }
                : null,
            }));
            const schedulePoll = (runId: string, outDir: string | undefined): void => {
              const timer = setTimeout(() => {
                pollTimers.delete(id);
                if (runTokens.get(id) !== token || !get().docs[id]) {
                  return;
                }
                void getProgress(runId)
                  .then((progress) => {
                    if (runTokens.get(id) !== token || !get().docs[id]) {
                      return;
                    }
                    update(id, (doc) => applyProgressToDoc(doc, progress, Date.now()));
                    const isCompleted = progress.completed || progress.status === "completed";
                    const isErrored = progress.status === "error";
                    if (isCompleted) {
                      stopTicking(id);
                      void get().loadViewerData(id, outDir);
                    } else if (isErrored) {
                      stopTicking(id);
                    } else {
                      schedulePoll(runId, outDir);
                    }
                  })
                  .catch((e) => {
                    if (runTokens.get(id) !== token) {
                      return;
                    }
                    console.error("[ERROR] Progress poll failed for run", runId, e);
                    stopTicking(id);
                    update(id, (doc) => stopRun(doc, Date.now(), `Progress polling failed: ${String(e)}`));
                  });
              }, TICK_MS);
              pollTimers.set(id, timer);
            };
            void startPipelineRun(toRunPayload(d, !d.plan.reuseResults))
              .then((res) => {
                if (runTokens.get(id) !== token || !get().docs[id]) {
                  return;
                }
                if (res.cached && res.dom && res.decision) {
                  update(id, (doc) => applyViewerDataToDoc(doc, res, Date.now()));
                  return;
                }
                const runId = res.run_id;
                const outDir = res.output_dir;
                if (!runId) {
                  update(id, (doc) => stopRun(doc, Date.now(), "Backend did not return a run_id"));
                  return;
                }
                update(id, (doc) => ({ ...doc, activeRunId: runId, outputDir: outDir ?? doc.outputDir }));
                schedulePoll(runId, outDir);
              })
              .catch((e) => {
                if (runTokens.get(id) !== token) {
                  return;
                }
                console.error("[ERROR] Backend /api/run failed for", d.path, e);
                update(id, (doc) => stopRun(doc, Date.now(), `Backend run failed: ${String(e)}`));
              });
            return;
          }
          update(id, (doc) => startRun(doc, Date.now()));
          ensureTicking(id);
        },

        stop: (id) => {
          nextToken(runTokens, id);
          stopTicking(id);
          update(id, (d) => ({ ...stopRun(d, Date.now()), activeRunId: null }));
        },

        resume: (id) => {
          update(id, (d) => resumeRun(d, Date.now()));
          if (get().docs[id]?.run?.status === "running") ensureTicking(id);
        },

        retry: (id, presetId, pages) => {
          stopJob(id);
          update(id, (d) => retryWithPreset(d, presetId, Date.now(), pages));
          if (get().docs[id]?.run?.status === "running") ensureTicking(id);
        },

        step: (id) => update(id, (d) => tick(d, Date.now())),

        rerunPage: (id, page, presetId, boost = 0) => {
          if (jobTimers.has(id)) return;
          update(id, (d) => startPageJob(d, page, presetId, Date.now()));
          if (!get().docs[id]?.pageJob) return;
          jobTimers.set(
            id,
            setTimeout(() => {
              jobTimers.delete(id);
              update(id, (d) => finishPageJob(d, Date.now(), boost));
            }, PAGE_JOB_MS),
          );
        },

        cancelPageJob: (id) => {
          stopJob(id);
          update(id, (d) => cancelPageJob(d, Date.now()));
        },

        setIssueStatus: (id, issueId, status) =>
          update(id, (d) => ({
            ...d,
            issues: d.issues.map((i) => (i.id === issueId ? { ...i, status } : i)),
            updatedAt: Date.now(),
          })),

        resetDemo: () => {
          for (const id of Object.keys(get().docs)) {
            nextToken(runTokens, id);
            nextToken(profileTokens, id);
            stopTicking(id);
            stopJob(id);
            forgetFile(id);
          }
          setCustomPresets([]);
          set({ ...initialState(), docsSource: "mock" });
        },
      };
    },
    {
      name: "cernodata-ui-v2",
      // Bumped when the stored shape changes; older data is discarded.
      version: 4,
      migrate: () => ({}) as Partial<State>,
      storage: createJSONStorage(() => (typeof localStorage !== "undefined" ? localStorage : memoryStorage())),
      // Documents come from the backend; persist only folders and UI settings.
      partialize: (s) => ({
        folders: s.folders,
        folderOrder: s.folderOrder,
        customPresets: s.customPresets,
        hintsOff: s.hintsOff,
        dismissedHints: s.dismissedHints,
      }),
      merge: (persisted, current) => {
        const saved = persisted as Partial<State> | undefined;
        if (!saved) {
          return current;
        }
        const folders = saved.folders ?? {};
        const folderOrder = (saved.folderOrder ?? []).filter((id) => id in folders);
        const customPresets = saved.customPresets ?? [];
        setCustomPresets(customPresets);
        return {
          ...current,
          folders,
          folderOrder,
          customPresets,
          hintsOff: saved.hintsOff ?? true,
          dismissedHints: saved.dismissedHints ?? [],
        };
      },
    },
  ),
);

export const useDoc = (id: string | null): Doc | undefined => useStore((s) => (id ? s.docs[id] : undefined));
