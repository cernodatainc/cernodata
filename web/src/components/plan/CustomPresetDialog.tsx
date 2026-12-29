import * as React from "react";
import { Globe, Terminal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { customPreset, DOC_TYPES, PRESETS, RECIPES } from "@/core/catalog";
import { useStore } from "@/core/store";
import type { CustomPresetConfig, DocType, HardwareProfile, OutputFormat } from "@/core/types";
import { cn } from "@/lib/utils";

const OUTPUT: { value: OutputFormat; label: string }[] = [
  { value: "dom_json", label: "DOM JSON" },
  { value: "markdown", label: "Markdown" },
  { value: "text", label: "Plain text" },
  { value: "hocr", label: "hOCR HTML" },
];

const HARDWARE: { value: HardwareProfile; label: string }[] = [
  { value: "light_cpu", label: "Light CPU" },
  { value: "heavy_cpu", label: "Heavy CPU" },
  { value: "gpu_vram", label: "GPU" },
];

const blank = (): CustomPresetConfig => ({
  backend: "cli",
  target: "",
  timeoutSec: 120,
  outputFormat: "dom_json",
  hardware: "light_cpu",
  bestTypes: [],
});

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 40);

/** Connect a command-line tool or an HTTP service as a preset. */
export function CustomPresetDialog({ open, onOpenChange, onAdded }: { open: boolean; onOpenChange: (o: boolean) => void; onAdded?: (id: string) => void }) {
  const custom = useStore((s) => s.customPresets);
  const [name, setName] = React.useState("");
  const [id, setId] = React.useState("");
  const [idTouched, setIdTouched] = React.useState(false);
  const [description, setDescription] = React.useState("");
  const [cfg, setCfg] = React.useState<CustomPresetConfig>(blank);
  const [recipe, setRecipe] = React.useState("none");

  const reset = () => {
    setName("");
    setId("");
    setIdTouched(false);
    setDescription("");
    setCfg(blank());
    setRecipe("none");
  };

  const loadRecipe = (rid: string) => {
    setRecipe(rid);
    const r = RECIPES.find((x) => x.id === rid);
    if (!r) return reset();
    setName(r.name);
    setId(r.id);
    setIdTouched(true);
    setDescription(r.description);
    setCfg({ ...r.cfg });
  };

  const finalId = id || slug(name);
  const taken = PRESETS.some((p) => p.id === finalId);
  const cliOk = cfg.backend === "http" ? /^https?:\/\/\S+$/.test(cfg.target) : cfg.target.includes("{input_path}");
  const valid = !!name.trim() && !!finalId && !taken && cliOk && cfg.timeoutSec > 0;

  const save = () => {
    if (!valid) return;
    useStore.getState().addCustomPreset(customPreset(finalId, name.trim(), description.trim(), cfg));
    toast(`${name.trim()} added`, { description: "It is now ranked with the other presets.", duration: 2500 });
    onAdded?.(finalId);
    reset();
    onOpenChange(false);
  };

  return (
    <Dialog
      side
      open={open}
      onOpenChange={onOpenChange}
      title="Connect your own OCR"
      description="Run a local command or call an HTTP service. It is ranked like the built-in presets."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!valid} onClick={save}>
            Add preset
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Start from" hint="Community recipes fill in the form for common engines.">
          <Select
            value={recipe}
            onValueChange={loadRecipe}
            options={[{ value: "none", label: "Start from scratch" }, ...RECIPES.map((r) => ({ value: r.id, label: r.name, hint: r.description }))]}
          />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Name">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Tesseract Multi-Lang" />
          </Field>
          <Field label="Preset id" hint={taken ? "This id belongs to a built-in preset." : undefined}>
            <Input
              value={idTouched ? id : slug(name)}
              onChange={(e) => {
                setIdTouched(true);
                setId(slug(e.target.value));
              }}
              placeholder="tesseract_custom"
              className={cn("font-mono text-[12px]", taken && "border-danger")}
            />
          </Field>
        </div>

        <Field label="Connection">
          <Segmented
            className="w-full"
            value={cfg.backend}
            onChange={(v) => setCfg({ ...cfg, backend: v, target: "" })}
            options={[
              { value: "cli", label: <span className="flex items-center gap-1.5"><Terminal className="size-3.5" />Command line</span> },
              { value: "http", label: <span className="flex items-center gap-1.5"><Globe className="size-3.5" />HTTP service</span> },
            ]}
          />
        </Field>

        {cfg.backend === "cli" ? (
          <Field label="Command" hint="Use {input_path}, {output_path} and {language}.">
            <Input
              value={cfg.target}
              onChange={(e) => setCfg({ ...cfg, target: e.target.value })}
              placeholder="tesseract {input_path} {output_path} -l {language}"
              className="font-mono text-[12px]"
            />
          </Field>
        ) : (
          <Field label="Endpoint URL" hint="Pages are sent to this address. The preset is not available when work must stay on this machine.">
            <Input
              value={cfg.target}
              onChange={(e) => setCfg({ ...cfg, target: e.target.value })}
              placeholder="http://127.0.0.1:8866/predict/ocr_system"
              className="font-mono text-[12px]"
            />
          </Field>
        )}

        <div className="grid grid-cols-3 gap-3">
          <Field label="Output">
            <Select value={cfg.outputFormat} onValueChange={(v) => setCfg({ ...cfg, outputFormat: v as OutputFormat })} options={OUTPUT} />
          </Field>
          <Field label="Hardware">
            <Select value={cfg.hardware} onValueChange={(v) => setCfg({ ...cfg, hardware: v as HardwareProfile })} options={HARDWARE} />
          </Field>
          <Field label="Timeout, s">
            <Input
              inputMode="numeric"
              value={String(cfg.timeoutSec)}
              onChange={(e) => setCfg({ ...cfg, timeoutSec: Math.max(0, Number(e.target.value.replace(/\D/g, "")) || 0) })}
              className="font-mono"
            />
          </Field>
        </div>

        <Field label="Best for">
          <div className="flex flex-wrap gap-1.5">
            {DOC_TYPES.map((t) => {
              const on = cfg.bestTypes.includes(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setCfg({ ...cfg, bestTypes: on ? cfg.bestTypes.filter((x) => x !== t.id) : [...cfg.bestTypes, t.id as DocType] })}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-[12px] transition-colors active:scale-95",
                    on ? "border-foreground bg-foreground text-white" : "border-border hover:border-foreground/40",
                  )}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </Field>

        <Field label="Notes">
          <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Language packs, usage notes" />
        </Field>

        {custom.length ? (
          <div className="border-t border-border pt-4">
            <div className="mb-2 text-[12px] font-medium">Your presets</div>
            <ul className="space-y-1.5">
              {custom.map((p) => (
                <li key={p.id} className="flex items-center gap-3 rounded-md border border-border px-3 py-2">
                  {p.custom?.backend === "http" ? <Globe className="size-3.5 text-muted-foreground" /> : <Terminal className="size-3.5 text-muted-foreground" />}
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium">{p.name}</span>
                    <span className="block truncate font-mono text-[11px] text-muted-foreground">{p.custom?.target}</span>
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove ${p.name}`}
                    onClick={() => {
                      useStore.getState().removeCustomPreset(p.id);
                      toast(`${p.name} removed`, {
                        duration: 4000,
                        action: { label: "Undo", onClick: () => useStore.getState().addCustomPreset(p) },
                      });
                    }}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
