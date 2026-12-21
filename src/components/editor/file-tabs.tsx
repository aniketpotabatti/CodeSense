import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { downloadSource, savePicker, saveSource } from "@/lib/codesense/source-export";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { closeFile, isOpen, moveTab } from "@/lib/codesense/workspace";
import type { FileTab } from "@/lib/codesense/types";
import { Versions } from "./refactor-diff-dialog";
import { Ellipsis, Pin, FileCode2, FileJson } from "lucide-react";
import { useCodesense } from "@/lib/codesense/store";
import { cn } from "@/lib/utils";

const LANGUAGE_ICONS: Record<string, React.ElementType> = {
  json: FileJson,
};

const LANGUAGE_COLORS: Record<string, string> = {
  typescript: "text-blue-400",
  javascript: "text-yellow-400",
  python: "text-blue-600",
  go: "text-cyan-400",
  rust: "text-orange-400",
  java: "text-amber-500",
};

function LanguageIcon({ language, active }: { language: string; active: boolean }) {
  const Icon = LANGUAGE_ICONS[language] ?? FileCode2;
  const color = active ? "text-foreground" : (LANGUAGE_COLORS[language] ?? "text-muted opacity-70");
  return <Icon className={cn("size-3.5 shrink-0", color)} />;
}

type Rename = (file: FileTab) => void;
const state = useCodesense.getState;

function close(file: FileTab, remove = false) {
  const dirty = file.savedContent !== undefined;
  if (remove || dirty) {
    const message = remove
      ? "Move " + file.name + " to workspace trash? You can restore it from the explorer."
      : "Close " + file.name + "? Your draft will remain in the explorer.";
    if (!window.confirm((dirty ? "This file has unsaved edits. " : "") + message)) return;
  }
  const { files, activeFileId, updateWorkspace } = state();
  const next = closeFile(files, activeFileId, file.id, remove);
  updateWorkspace(next.files, next.active);
  if (remove) toast.success("Moved to workspace trash");
}

export function FileMenu({
  file,
  rename,
  visible,
  onVisible,
}: {
  file: FileTab;
  rename: Rename;
  visible?: boolean;
  onVisible?: (open: boolean) => void;
}) {
  const update = useCodesense((s) => s.updateWorkspace);
  const active = useCodesense((s) => s.activeFileId === file.id);
  const last = useCodesense(
    (s) =>
      s.files.filter((f) => !f.deleted && (f.closed ?? 0) > 0).sort((a, b) => b.closed! - a.closed!)[0],
  );
  return (
    <DropdownMenu open={visible} onOpenChange={onVisible}>
      <DropdownMenuTrigger asChild>
        <button
          className="shrink-0 rounded p-1.5 text-muted hover:bg-background hover:text-foreground focus-visible:ring-1 focus-visible:ring-accent"
          aria-label={"Actions for " + file.name}
          title="File actions (Shift+F10)"
        >
          <Ellipsis className="size-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {active && (
          <DropdownMenuItem
            onSelect={() => state().saveDraft()}
            disabled={file.savedContent === undefined}
          >
            Save in browser
          </DropdownMenuItem>
        )}
        {savePicker() && (
          <DropdownMenuItem
            onSelect={async () => {
              try {
                const name = await saveSource(file);
                if (name) toast.success(`Saved ${name} to disk`);
              } catch (error) {
                if (error instanceof DOMException && error.name === "AbortError") return;
                toast.error("Could not save to disk. Try Download file.");
              }
            }}
          >
            Save as…
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => downloadSource(file)}>Download file</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => {
          const { files, updateWorkspace } = state();
          updateWorkspace(files.map(f => f.id === file.id ? { ...f, excludeAI: !f.excludeAI } : f));
        }}>
          {file.excludeAI ? "Remove AI exclusion" : "Exclude from AI"}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => rename(file)}>Rename</DropdownMenuItem>
        {isOpen(file) && (
          <DropdownMenuItem
            onSelect={() => {
              update(state().files.map((f) => (f.id === file.id ? { ...f, pinned: !f.pinned } : f)));
            }}
          >
            {file.pinned ? "Unpin tab" : "Pin tab"}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onSelect={async () => {
            try {
              await navigator.clipboard.writeText(file.name);
              toast.success("Path copied");
            } catch {
              toast.error("Clipboard unavailable");
            }
          }}
        >
          Copy file path
        </DropdownMenuItem>
        {isOpen(file) && <DropdownMenuItem onSelect={() => close(file)}>Close tab</DropdownMenuItem>}
        {last && (
          <DropdownMenuItem
            onSelect={() => {
              update(
                state().files.map((f) => (f.id === last.id ? { ...f, closed: undefined } : f)),
                last.id,
              );
            }}
          >
            Reopen closed tab
          </DropdownMenuItem>
        )}
        <DropdownMenuItem className="text-destructive" onSelect={() => close(file, true)}>
          Delete from workspace
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function FileTabs({ rename }: { rename: Rename }) {
  const files = useCodesense((s) => s.files);
  const activeFileId = useCodesense((s) => s.activeFileId);
  const setActiveFile = useCodesense((s) => s.setActiveFile);
  const [menu, setMenu] = useState("");
  const current = useRef<HTMLButtonElement>(null);
  const visible = files.filter(isOpen).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
  const activeIndex = visible.findIndex((file) => file.id === activeFileId);
  useEffect(() => {
    current.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeFileId, activeIndex]);
  return (
    <div className="flex min-w-0 flex-1 items-center">
      <Versions key={activeFileId} />
      <div
        role="tablist"
        aria-label="Open files"
        className="flex min-w-0 items-end gap-1 overflow-x-auto px-1 pt-1"
      >
        {visible.map((file, index) => {
          const active = file.id === activeFileId;
          const label = file.name.split("/").pop();
          const dirty = file.savedContent !== undefined;
          return (
            <div
              key={file.id}
              className={cn(
                "flex shrink-0 items-center rounded-t-md border-b-2",
                active
                  ? "border-accent bg-background text-foreground"
                  : "border-transparent text-muted hover:bg-surface-2",
              )}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("application/x-codesense-tab", file.id);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes("application/x-codesense-tab")) e.preventDefault();
              }}
              onDrop={(e) => {
                const id = e.dataTransfer.getData("application/x-codesense-tab");
                if (!id) return;
                e.preventDefault();
                state().updateWorkspace(moveTab(files, id, file.id));
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu(file.id);
              }}
            >
              <button
                ref={active ? current : null}
                role="tab"
                type="button"
                aria-selected={active}
                aria-label={
                  file.name +
                  " (" +
                  file.language +
                  ")" +
                  (dirty ? " · Unsaved" : "") +
                  (file.pinned ? " · Pinned" : "")
                }
                title={file.name + " · Double-click to rename · Shift+F10 for actions"}
                className="flex h-11 items-center gap-2 px-2 font-mono text-xs focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent md:h-9"
                onClick={() => setActiveFile(file.id)}
                onDoubleClick={() => rename(file)}
                onMouseDown={(e) => {
                  if (e.button === 1) e.preventDefault();
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) close(file);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
                    e.preventDefault();
                    setMenu(file.id);
                  } else if (e.key === "F2") {
                    e.preventDefault();
                    rename(file);
                  } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                    e.preventDefault();
                    setActiveFile(
                      visible[
                        (index + (e.key === "ArrowLeft" ? -1 : 1) + visible.length) % visible.length
                      ].id,
                    );
                    requestAnimationFrame(() => current.current?.focus());
                  }
                }}
              >
                {file.pinned ? (
                  <Pin className="size-3 text-accent" />
                ) : (
                  <LanguageIcon language={file.language} active={active} />
                )}
                <span className="max-w-40 truncate">{label}</span>
                {dirty && <span className="size-1.5 rounded-full bg-accent" />}
              </button>
              <FileMenu
                file={file}
                rename={rename}
                visible={menu === file.id}
                onVisible={(open) => setMenu(open ? file.id : "")}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
