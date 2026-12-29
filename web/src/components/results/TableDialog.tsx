import * as React from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { Dialog } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { deleteColumn, deleteRow, evenRows, insertColumn, insertRow, tableMarkdown } from "@/core/elements";
import { cn } from "@/lib/utils";
import { copyText } from "./shared";

/**
 * Full view of a table: an editable grid and its Markdown. Edits stay in a draft
 * until Save. Render it only while open, so every opening starts from the saved table.
 */
export function TableDialog({ rows, onSave, onClose }: { rows: string[][]; onSave: (rows: string[][]) => void; onClose: () => void }) {
  const [draft, setDraft] = React.useState(() => evenRows(rows));
  const changed = JSON.stringify(draft) !== JSON.stringify(evenRows(rows));
  const markdown = tableMarkdown(draft);

  const save = () => {
    if (changed) onSave(draft);
    toast(changed ? "Table saved" : "No changes to save", { duration: 1800 });
  };

  return (
    <Tabs defaultValue="table">
      <Dialog
        open
        onOpenChange={(o) => !o && onClose()}
        title="Table"
        keepOpen={changed}
        className="h-[min(85vh,560px)] w-[860px]"
        header={
          <>
            <TabsList aria-label="Table view" className="self-stretch border-b-0 px-0">
              <TabsTrigger value="table" className="h-auto self-stretch">
                Table
              </TabsTrigger>
              <TabsTrigger value="markdown" className="h-auto self-stretch">
                Markdown
              </TabsTrigger>
            </TabsList>
            <span className="flex-1" />
            <Button size="sm" variant="action" onClick={save}>
              Save
            </Button>
          </>
        }
      >
        <TabsContent value="table">
          <TableGrid rows={draft} onChange={setDraft} />
        </TabsContent>
        <TabsContent value="markdown" className="h-full">
          <div className="flex h-full items-start gap-3 rounded-md bg-[#f5f6f7] p-3">
            <pre className="max-h-full min-w-0 flex-1 overflow-auto py-1 font-mono text-[12px] leading-relaxed">{markdown}</pre>
            <Button
              size="sm"
              variant="outline"
              className="bg-[#fdfcfc]"
              onClick={async () => {
                if (await copyText(markdown)) toast("Table copied", { duration: 1800 });
              }}
            >
              <Copy className="!size-3.5" />
              Copy
            </Button>
          </div>
        </TabsContent>
      </Dialog>
    </Tabs>
  );
}

function TableGrid({ rows, onChange }: { rows: string[][]; onChange: (rows: string[][]) => void }) {
  /** Cell the menu was opened on. */
  const [at, setAt] = React.useState({ row: 0, col: 0 });
  const [menu, setMenu] = React.useState(false);
  const table = React.useRef<HTMLTableElement>(null);
  const cellAt = (row: number, col: number) => table.current?.rows[row]?.cells[col]?.querySelector("textarea");

  return (
    <ContextMenu onOpenChange={setMenu}>
      <div className="overflow-x-auto rounded-md border border-border">
        <ContextMenuTrigger asChild>
          <table ref={table} className="w-full border-collapse text-[12px]">
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className={cn("border-b border-border last:border-b-0", ri === 0 && "bg-surface-muted font-medium")}>
                  {r.map((c, ci) => (
                    <td
                      key={ci}
                      onContextMenu={() => setAt({ row: ri, col: ci })}
                      onClick={() => cellAt(ri, ci)?.focus()}
                      className={cn(
                        "cursor-text border-r border-border p-0 align-top last:border-r-0 focus-within:shadow-[inset_0_0_0_1px_var(--foreground)]",
                        menu && at.row === ri && at.col === ci && "bg-active",
                      )}
                    >
                      <textarea
                        rows={1}
                        aria-label={`Row ${ri + 1}, column ${ci + 1}`}
                        value={c}
                        // A line break would break the Markdown table.
                        onChange={(e) => onChange(rows.map((row, i) => (i === ri ? row.map((v, j) => (j === ci ? e.target.value.replace(/\s*\n\s*/g, " ") : v)) : row)))}
                        onKeyDown={(e) => {
                          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                          e.preventDefault();
                          cellAt(ri + (e.shiftKey ? -1 : 1), ci)?.focus();
                        }}
                        className="block w-full min-w-24 resize-none overflow-hidden bg-transparent px-2.5 py-1.5 outline-none [field-sizing:content]"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </ContextMenuTrigger>
      </div>
      <ContextMenuContent>
        <ContextMenuItem icon={<ColumnLeftIcon />} onSelect={() => onChange(insertColumn(rows, at.col))}>
          Insert column left
        </ContextMenuItem>
        <ContextMenuItem icon={<ColumnRightIcon />} onSelect={() => onChange(insertColumn(rows, at.col + 1))}>
          Insert column right
        </ContextMenuItem>
        <ContextMenuItem icon={<RowAboveIcon />} onSelect={() => onChange(insertRow(rows, at.row))}>
          Insert row above
        </ContextMenuItem>
        <ContextMenuItem icon={<RowBelowIcon />} onSelect={() => onChange(insertRow(rows, at.row + 1))}>
          Insert row below
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem icon={<DeleteRowIcon />} disabled={rows.length < 2} onSelect={() => onChange(deleteRow(rows, at.row))}>
          Delete row
        </ContextMenuItem>
        <ContextMenuItem icon={<DeleteColumnIcon />} disabled={rows[0].length < 2} onSelect={() => onChange(deleteColumn(rows, at.col))}>
          Delete column
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

const Icon = ({ children }: { children: React.ReactNode }) => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
);
const ColumnLeftIcon = () => <Icon><rect x="9.5" y="2" width="4.5" height="12" rx="1" /><path d="M1.5 8h5M4 5.5v5" /></Icon>;
const ColumnRightIcon = () => <Icon><rect x="2" y="2" width="4.5" height="12" rx="1" /><path d="M9.5 8h5M12 5.5v5" /></Icon>;
const RowAboveIcon = () => <Icon><rect x="2" y="9.5" width="12" height="4.5" rx="1" /><path d="M8 1.5v5M5.5 4h5" /></Icon>;
const RowBelowIcon = () => <Icon><rect x="2" y="2" width="12" height="4.5" rx="1" /><path d="M8 9.5v5M5.5 12h5" /></Icon>;
const DeleteRowIcon = () => <Icon><rect x="1.5" y="5" width="13" height="6" rx="1" /><path d="m6.75 6.75 2.5 2.5m0-2.5-2.5 2.5" /></Icon>;
const DeleteColumnIcon = () => <Icon><rect x="5" y="1.5" width="6" height="13" rx="1" /><path d="m6.75 6.75 2.5 2.5m0-2.5-2.5 2.5" /></Icon>;
