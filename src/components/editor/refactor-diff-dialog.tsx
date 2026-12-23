import { ComparisonMetrics } from "./intelligence";
import * as Dialog from "@radix-ui/react-dialog";
import { History } from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getActiveFile, useCodesense } from "@/lib/codesense/store";
import { changes, checkpoints, saveCheckpoint, selectedText, type Checkpoint, type Hunk } from "@/lib/codesense/editing";

function Comparison({ title, onClose, children }: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm" />
        <Dialog.Content onOpenAutoFocus={() => {
          opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }} onCloseAutoFocus={event => {
          event.preventDefault();
          const button = opener.current;
          if (button?.isConnected && button !== document.body && !button.matches(":disabled")) button.focus();
          else useCodesense.getState().editor?.focus();
        }} className="fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[94vw] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-lg border border-border bg-surface p-4 shadow-xl">
          <Dialog.Title className="font-semibold">{title}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ChangeList({ hunks, excluded, toggle }: {
  hunks: Hunk[] | null;
  excluded?: Set<number>;
  toggle?: (index: number) => void;
}) {
  return (
    <div className="min-h-0 overflow-auto rounded-md border border-border bg-background text-sm">
      {!hunks && <p className="p-3">Comparison timed out. Try a smaller edit.</p>}
      {hunks?.length === 0 && <p className="p-3 text-muted">No differences</p>}
      {hunks?.map(({ before, after, line }, i) => (
        <section key={i} className="border-b border-border p-3 last:border-0">
          <label className="flex items-center gap-2 pb-2 text-xs text-muted">
            {toggle && <input type="checkbox" checked={!excluded?.has(i)} onChange={() => toggle(i)} />}
            {toggle && "Include change · "}Line {line}
          </label>
          {before && <pre className="whitespace-pre-wrap break-all bg-red-500/10 p-2 text-xs">− {before}</pre>}
          {after && <pre className="whitespace-pre-wrap break-all bg-emerald-500/10 p-2 text-xs">+ {after}</pre>}
        </section>
      ))}
    </div>
  );
}

export function RefactorDiffDialog({ file, original, modified, onClose, onApply }: {
  file: import("@/lib/codesense/types").FileTab;
  original: string;
  modified: string;
  onClose: () => void;
  onApply: (text: string) => void;
}) {
  const hunks = useMemo(() => changes(original, modified), [original, modified]);
  const [excluded, setExcluded] = useState(new Set<number>());
  return (
    <Comparison title="Apply refactor" onClose={onClose}>
      <Dialog.Description className="text-sm text-muted">
        Uncheck changes to leave those lines untouched. Applying saves a local checkpoint.
      </Dialog.Description>
      {hunks && <ComparisonMetrics file={file} modified={selectedText(original,hunks,excluded)} />}
      <ChangeList hunks={hunks} excluded={excluded} toggle={index => {
        const next = new Set(excluded);
        if (next.has(index)) next.delete(index);
        else next.add(index);
        setExcluded(next);
      }} />
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button disabled={!hunks || hunks.length === excluded.size}
          onClick={() => hunks && onApply(selectedText(original, hunks, excluded))}>
          Apply selected
        </Button>
      </div>
    </Comparison>
  );
}

export function Versions() {
  const file = useCodesense(getActiveFile);
  const applyEdit = useCodesense(s => s.applyEdit);
  const [items, setItems] = useState<Checkpoint[] | null>(null);
  const [from, setFrom] = useState(-1);
  const [to, setTo] = useState(0);
  const original = items?.[from]?.content ?? file.content;
  const modified = items?.[to]?.content ?? file.content;
  const hunks = useMemo(() => items?.length ? changes(original, modified) : [], [items, original, modified]);

  function load(save: boolean) {
    try {
      const versions = save ? saveCheckpoint(file, "Manual") : checkpoints(file.id);
      if (save && !versions.length) return toast.info("Source history is disabled in Settings.");
      setItems(versions);
      setFrom(-1);
      setTo(0);
      if (save) toast.success("Current version saved");
    } catch {
      toast.error("Could not access local checkpoints. Check browser storage.");
    }
  }

  return (
    <>
      <Button size="icon" variant="ghost" aria-label="File versions" title="File versions" onClick={() => load(false)}>
        <History className="size-4" />
      </Button>
      {items && (
        <Comparison title={"Versions · " + file.name} onClose={() => setItems(null)}>
          <Dialog.Description className="text-sm text-muted">
            The latest 20 checkpoints stay in this browser. Restoring saves your current draft first.
          </Dialog.Description>
          {items.length > 0 && (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                {["From", "To"].map((label, i) => (
                  <label key={label} className="min-w-0 text-xs">{label}
                    <select aria-label={label} className="mt-1 w-full rounded border border-border bg-background p-2"
                      value={i ? to : from} onChange={event => (i ? setTo : setFrom)(Number(event.target.value))}>
                      <option value={-1}>Current draft</option>
                      {items.map((item, index) => (
                        <option key={index} value={index}>#{items.length - index} · {item.label} · {new Date(item.time).toLocaleString()}</option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <ChangeList hunks={hunks} />
            </>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => setItems(null)}>Close</Button>
            <Button size="sm" variant="outline" onClick={() => load(true)}>Save checkpoint</Button>
            {items.length > 0 && <Button size="sm" disabled={from !== -1 || !hunks?.length || to < 0}
              onClick={() => {
                if (applyEdit(file, modified, "Before restore")) {
                  setItems(null);

                }
              }}>Restore version</Button>}
          </div>
        </Comparison>
      )}
    </>
  );
}
