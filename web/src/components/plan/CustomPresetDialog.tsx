import * as React from "react";
import { Globe, Terminal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { customPreset, DOC_TYPES, recipes, sharedPresets } from "@/core/catalog";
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

const CONNECTIONS = [
  { value: "cli", label: "Command line", Icon: Terminal },
  { value: "http", label: "HTTP service", Icon: Globe },
] as const;

/** Looks and moves like ViewToggle in Documents: a bordered tile slides under the active option. The tile has the colour of the current view button in the top bar. */
function ConnectionToggle({ value, onChange }: { value: CustomPresetConfig["backend"]; onChange: (v: CustomPresetConfig["backend"]) => void }) {
  return (
    <div role="radiogroup" aria-label="Connection" className="relative flex rounded-md bg-white/40">
      <span
        aria-hidden
        className={cn(
          "absolute top-0 h-[30px] w-1/2 rounded-md border border-border bg-[#eff1f2] transition-[left] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]",
          value === "http" ? "left-1/2" : "left-0",
        )}
      />
      {CONNECTIONS.map(({ value: v, label, Icon }) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={v === value}
          onClick={() => onChange(v)}
          className={cn(
            "relative flex h-[30px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-[13px] font-medium transition-colors duration-150",
            v === value ? "text-foreground" : "text-[#8a8f96] hover:text-foreground",
          )}
        >
          <Icon className="size-3.5" />
          {label}
        </button>
      ))}
    </div>
  );
}

/** Like Field, for a group of buttons: a real label would pass its hover and clicks to the first button. */
function ButtonGroupField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-[12px] font-medium">{label}</div>
      {children}
    </div>
  );
}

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
    const r = recipes().find((x) => x.id === rid);
    if (!r) return reset();
    setName(r.name);
    setId(r.id);
    setIdTouched(true);
    setDescription(r.description);
    setCfg({ ...r.cfg });
  };

  const finalId = id || slug(name);
  const taken = sharedPresets().some((p) => p.id === finalId);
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
      title="Connect your own parser"
      description="Run a local command or call an HTTP service. It is ranked like the built-in presets."
      footer={
        <>
          <Button size="sm" variant="ghost" className="h-9 border border-border" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button size="sm" variant="action" className="h-9" disabled={!valid} onClick={save}>
            Add parser
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Start from" description="Community recipes fill in the form for common engines.">
          <Select
            value={recipe}
            onValueChange={loadRecipe}
            options={[{ value: "none", label: "Start from scratch" }, ...recipes().map((r) => ({ value: r.id, label: r.name, hint: r.description }))]}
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

        <ButtonGroupField label="Connection">
          <ConnectionToggle value={cfg.backend} onChange={(v) => setCfg({ ...cfg, backend: v, target: "" })} />
        </ButtonGroupField>

        {cfg.backend === "cli" ? (
          <Field label="Command" description="Use {input_path}, {output_path} and {language}.">
            <Input
              value={cfg.target}
              onChange={(e) => setCfg({ ...cfg, target: e.target.value })}
              placeholder="tesseract {input_path} {output_path} -l {language}"
              className="font-mono text-[12px]"
            />
          </Field>
        ) : (
          <Field label="Endpoint URL" description="Pages are sent to this address. The preset is not available when work must stay on this machine.">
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

        <ButtonGroupField label="Best for">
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
                    on ? "border-border bg-[#eff1f2]" : "border-border hover:border-foreground/40",
                  )}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </ButtonGroupField>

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
