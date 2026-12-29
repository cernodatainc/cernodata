import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("./files", () => ({
  registerFile: vi.fn(),
  forgetFile: vi.fn(),
  hasFile: () => false,
  readPageCount: vi.fn(() => Promise.resolve(3)),
  renderPage: () => null,
}));

import { TICK_MS, useStore } from "./store";
import { docState } from "./simulate";

const s = () => useStore.getState();

beforeEach(() => {
  vi.useFakeTimers();
  s().resetDemo();
});

afterEach(() => {
  s().resetDemo();
  vi.useRealTimers();
});

const draftId = () => s().order.find((id) => docState(s().docs[id]) === "draft")!;
const acceptedId = () => s().order.find((id) => docState(s().docs[id]) === "accepted")!;

describe("store", () => {
  test("stopping one document never touches another", () => {
    const a = draftId();
    const b = acceptedId();
    const bBefore = s().docs[b];
    s().start(a);
    vi.advanceTimersByTime(TICK_MS * 3);
    s().stop(a);
    const stoppedA = s().docs[a];
    expect(stoppedA.run!.status).toBe("stopped");
    vi.advanceTimersByTime(TICK_MS * 20);
    expect(s().docs[a]).toBe(stoppedA); // no ticks after stop
    expect(s().docs[b]).toBe(bBefore);
  });

  test("two runs in parallel advance independently", async () => {
    const a = draftId();
    const up = s().addUpload(new File(["x"], "Fresh_Upload.pdf"));
    await vi.waitFor(() => expect(s().docs[up].pageCount).toBe(3));
    s().start(a);
    s().start(up);
    vi.advanceTimersByTime(TICK_MS * 2);
    s().stop(up);
    vi.advanceTimersByTime(TICK_MS * 2);
    expect(s().docs[up].run!.status).toBe("stopped");
    expect(s().docs[a].run!.status).toBe("running");
    expect(s().docs[up].run!.pages).toHaveLength(3);
    expect(s().docs[a].run!.pages).toHaveLength(s().docs[a].pageCount!);
  });

  test("a new upload gets its own id, goes first and starts as a draft", async () => {
    const before = s().order.length;
    const id = s().addUpload(new File(["x"], "Brand_New.pdf"));
    expect(s().order[0]).toBe(id);
    expect(s().order).toHaveLength(before + 1);
    expect(s().docs[id].name).toBe("Brand_New.pdf");
    expect(docState(s().docs[id])).toBe("reading");
    await vi.waitFor(() => expect(docState(s().docs[id])).toBe("draft"));
    expect(s().docs[id].elements.every((e) => e.page <= 3)).toBe(true);
  });

  test("plan edits are refused while running and allowed after stop", () => {
    const a = draftId();
    s().start(a);
    const version = s().docs[a].planVersion;
    s().setTarget(a, 0.5);
    expect(s().docs[a].plan.targetConfidence).not.toBe(0.5);
    expect(s().docs[a].planVersion).toBe(version);
    s().stop(a);
    s().setTarget(a, 0.5);
    expect(s().docs[a].plan.targetConfidence).toBe(0.5);
    expect(s().docs[a].planVersion).toBe(version + 1);
  });

  test("removing a running document stops its timer and undo restores it stopped", () => {
    const a = draftId();
    s().start(a);
    vi.advanceTimersByTime(TICK_MS * 2);
    const removed = s().removeDoc(a)!;
    vi.advanceTimersByTime(TICK_MS * 5);
    expect(s().docs[a]).toBeUndefined();
    expect(removed.run!.status).toBe("stopped");
    s().restoreDoc(removed);
    expect(s().docs[a].run!.status).toBe("stopped");
  });

  test("a run started from the store completes and ends ticking", () => {
    const a = draftId();
    s().start(a);
    vi.advanceTimersByTime(TICK_MS * 200);
    expect(s().docs[a].run!.status).toBe("completed");
    const done = s().docs[a];
    vi.advanceTimersByTime(TICK_MS * 10);
    expect(s().docs[a]).toBe(done);
  });

  test("editing the plan after a run can be discarded", () => {
    const b = acceptedId();
    const version = s().docs[b].planVersion;
    s().setTarget(b, 0.6);
    expect(docState(s().docs[b])).toBe("outdated");
    s().discardPlanChanges(b);
    expect(s().docs[b].planVersion).toBe(version);
    expect(docState(s().docs[b])).toBe("accepted");
  });

  test("uploads land in the chosen folder and removing a folder keeps its documents", async () => {
    const f = s().createFolder("Invoices");
    const id = s().addUpload(new File(["x"], "inv.pdf"), f);
    expect(s().docs[id].folderId).toBe(f);
    s().removeFolder(f);
    expect(s().folders[f]).toBeUndefined();
    expect(s().docs[id].folderId).toBeNull();
    await vi.waitFor(() => expect(s().docs[id].pageCount).toBe(3));
  });
});


describe("store: editing and history", () => {
  test("element edits can be undone, redone and saved", () => {
    const id = acceptedId();
    const before = s().docs[id].elements;
    s().editElement(id, before[0].id, { text: "Changed" });
    expect(s().docs[id].elements[0].text).toBe("Changed");
    expect(s().docs[id].dirty).toBe(true);
    s().undoEdit(id);
    expect(s().docs[id].elements).toBe(before);
    s().redoEdit(id);
    expect(s().docs[id].elements[0].text).toBe("Changed");
    s().saveAnnotations(id);
    expect(s().docs[id].dirty).toBe(false);
  });

  test("a new edit clears the redo stack", () => {
    const id = acceptedId();
    const first = s().docs[id].elements[0].id;
    s().editElement(id, first, { text: "One" });
    s().undoEdit(id);
    s().editElement(id, first, { text: "Two" });
    s().redoEdit(id);
    expect(s().docs[id].elements[0].text).toBe("Two");
  });

  test("re-running keeps the old run in history and reuses passed pages", () => {
    const id = acceptedId();
    const old = s().docs[id].run!;
    s().start(id);
    const doc = s().docs[id];
    expect(doc.pastRuns[0].id).toBe(old.id);
    const reused = doc.run!.pages.filter((p) => p.status === "passed").length;
    expect(reused).toBeGreaterThan(0);
    vi.advanceTimersByTime(TICK_MS * 40);
    s().restoreRun(id, old.id);
    expect(s().docs[id].run!.id).toBe(old.id);
    expect(s().docs[id].pastRuns.some((r) => r.id !== old.id)).toBe(true);
  });

  test("turning reuse off parses every page again", () => {
    const id = acceptedId();
    s().setReuseResults(id, false);
    s().start(id);
    expect(s().docs[id].run!.pages.every((p) => p.status === "pending")).toBe(true);
  });

  test("custom presets join the ranking and can be removed", async () => {
    const { customPreset, rankPresets } = await import("./catalog");
    s().addCustomPreset(
      customPreset("my_ocr", "My OCR", "", {
        backend: "cli",
        target: "my-ocr {input_path} {output_path}",
        timeoutSec: 60,
        outputFormat: "text",
        hardware: "gpu_vram",
        bestTypes: ["scanned_form"],
      }),
    );
    const profile = { docType: "scanned_form" as const, language: "en", priority: "precision" as const, offlineOnly: true };
    expect(rankPresets(profile).map((r) => r.presetId)).toContain("my_ocr");
    s().removeCustomPreset("my_ocr");
    expect(rankPresets(profile).map((r) => r.presetId)).not.toContain("my_ocr");
  });

  test("accepting a category marks all its open issues as false positives", () => {
    const id = s().order.find((x) => docState(s().docs[x]) === "review")!;
    const checkId = s().docs[id].issues.find((i) => i.status === "open")!.checkId;
    s().acceptCategory(id, checkId);
    expect(s().docs[id].issues.filter((i) => i.checkId === checkId).every((i) => i.status !== "open")).toBe(true);
  });

  test("a hand-drawn section is filled by OCR, and can be stopped", () => {
    const id = acceptedId();
    s().editElements(id, (els) => [...els, { id: "sec", page: 1, kind: "paragraph", text: "", bbox: [0.1, 0.5, 0.4, 0.1], manual: true }]);
    s().ocrSection(id, "sec", s().docs[id].plan.presetOrder[0], true);
    expect(s().docs[id].pageJob?.elementId).toBe("sec");
    vi.advanceTimersByTime(2000);
    expect(s().docs[id].elements.find((e) => e.id === "sec")!.text.length).toBeGreaterThan(0);
    s().ocrSection(id, "sec", s().docs[id].plan.presetOrder[0], false);
    s().cancelPageJob(id);
    vi.advanceTimersByTime(2000);
    expect(s().docs[id].pageJob).toBeNull();
  });

  test("files added by path get a page count right away", () => {
    const id = s().addPath("C:\\data\\Agreement 2024.pdf")!;
    expect(s().docs[id].pageCount).toBeGreaterThan(0);
    expect(s().docs[id].name).toBe("Agreement 2024.pdf");
    expect(s().addPath("notes.txt")).toBeNull();
  });
});
