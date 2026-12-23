import { Intelligence } from "./intelligence";
import { ProjectActions } from "./project-actions";
import { useEffect, useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ChevronRight,
  FileCode2,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderTree,
  History,
  Search,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { useMediaQuery } from "@/hooks/use-media-query";
import { reloadConfirmed, useCodesense } from "@/lib/codesense/store";
import { languageFor, newFile, readFiles, searchFiles, validatePath } from "@/lib/codesense/workspace";
import type { FileTab } from "@/lib/codesense/types";
import { FileMenu, FileTabs } from "./file-tabs";

const state = useCodesense.getState;
const field =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent";

export function openFile(file: FileTab, line = 0) {
  const { files, updateWorkspace, editor, setActiveFile } = state();
  if (file.deleted) {
    const conflict = validatePath(file.name, files, file.id);
    if (conflict)
      return toast.error("Rename the conflicting workspace path before restoring this file.");
  }
  if (file.closed || file.deleted) {
    updateWorkspace(
      files.map((f) => (f.id === file.id ? { ...f, closed: undefined, deleted: false } : f)),
      file.id,
    );
  } else setActiveFile(file.id);
  if (!editor || !line) return;
  const jump = () => {
    editor.setPosition({ lineNumber: line, column: 1 });
    editor.revealLineInCenter(line);
    editor.focus();
  };
  if (editor.getModel()?.uri.path === "/" + file.id) jump();
  else {
    const once = editor.onDidChangeModel(() => {
      once.dispose();
      requestAnimationFrame(() => {
        if (editor.getModel()?.uri.path === "/" + file.id) jump();
      });
    });
  }
}

function PathDialog({ file, close }: { file: FileTab | null; close: () => void }) {
  const [name, setName] = useState(file?.name ?? "");
  const [error, setError] = useState("");
  return (
    <Dialog.Root
      open
      onOpenChange={(value) => {
        if (!value) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-background/75" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[92vw] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-surface p-5">
          <Dialog.Title className="font-semibold">{file ? "Rename file" : "New file"}</Dialog.Title>
          <Dialog.Description className="my-3 text-sm text-muted">
            Use / for folders. Changes stay in this browser workspace.
          </Dialog.Description>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const { files, updateWorkspace } = state();
              const problem = validatePath(name, files, file?.id);
              if (problem) return setError(problem);
              if (file) {
                updateWorkspace(
                  files.map((f) => (f.id === file.id ? { ...f, name, language: languageFor(name) } : f)),
                );
              } else {
                const created = newFile(name);
                updateWorkspace([...files, created], created.id);
              }
              close();
            }}
          >
            <input
              className={field}
              aria-label="File path"
              placeholder="src/main.ts"
              value={name}
              onFocus={(e) => e.target.select()}
              onChange={(e) => {
                setName(e.target.value);
                setError("");
              }}
            />
            {error && (
              <p role="alert" className="mt-2 text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={close}>
                Cancel
              </Button>
              <Button type="submit">{file ? "Rename" : "Create file"}</Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type TreeProps = {
  files: FileTab[];
  prefix?: string;
  select: (file: FileTab, line?: number) => void;
  rename: (file: FileTab) => void;
};

function Tree({ files, prefix = "", select, rename }: TreeProps) {
  const active = useCodesense((s) => s.activeFileId);
  const folders = new Map<string, FileTab[]>();
  const leaves = [];
  for (const file of files) {
    const relative = file.name.slice(prefix.length);
    const slash = relative.indexOf("/");
    if (slash < 0) leaves.push(file);
    else {
      const folder = relative.slice(0, slash);
      if (!folders.has(folder)) folders.set(folder, []);
      folders.get(folder)!.push(file);
    }
  }
  return (
    <>
      {[...folders].map(([folder, children]) => (
        <details key={folder} className="group" open>
          <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded px-1 py-2 text-xs hover:bg-surface-2">
            <ChevronRight className="size-3 shrink-0 group-open:rotate-90" />
            <Folder className="size-3.5 shrink-0 text-accent" />
            <span className="truncate">{folder}</span>
          </summary>
          <div className="ml-2 border-l border-border pl-2">
            <Tree files={children} prefix={prefix + folder + "/"} select={select} rename={rename} />
          </div>
        </details>
      ))}
      {leaves.map((file) => (
        <div
          key={file.id}
          className={
            "flex items-center rounded hover:bg-surface-2 " +
            (file.id === active ? "bg-surface-2 text-accent" : "")
          }
        >
          <button
            className="flex min-w-0 flex-1 items-center gap-2 px-2 py-2 text-left text-xs"
            title={file.name}
            onClick={() => select(file)}
          >
            <FileCode2 className="size-3.5 shrink-0" />
            <span className="truncate">{file.name.slice(prefix.length)}</span>
            {file.savedContent !== undefined && <span aria-label="Unsaved">●</span>}
          </button>
          <FileMenu file={file} rename={rename} />
        </div>
      ))}
    </>
  );
}

export function Workspace({ children }: { children: ReactNode }) {
  const files = useCodesense((s) => s.files);
  const mobile = useMediaQuery("(max-width: 767px)");
  const [shown, show] = useState(false);
  useEffect(() => {
    if (mobile && state().ask) show(false);
  }, [mobile]);
  const [path, setPath] = useState<FileTab | null | undefined>();
  const [query, search] = useState("");
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const last = files
    .filter((f) => f.closed && f.closed > 0 && !f.deleted)
    .sort((a, b) => b.closed! - a.closed!)[0];
  const deleted = files.filter((f) => f.deleted);
  const selected = (file: FileTab, line = 0) => {
    openFile(file, line);
    if (mobile) show(false);
  };
  const rename = (file: FileTab | null) => {
    if (mobile) show(false);
    setPath(file);
  };

  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || !event.shiftKey) return;
      if (event.key.toLowerCase() === "e") {
        event.preventDefault();
        show((value) => !value);
      }
    }
    function leave(event: BeforeUnloadEvent) {
      if (reloadConfirmed || !state().files.some((f) => !f.deleted && f.savedContent !== undefined)) return;
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("keydown", key);
    window.addEventListener("beforeunload", leave);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("beforeunload", leave);
    };
  }, []);

  async function load(list: FileList) {
    if (importing) return;
    setImporting(true);
    try {
      const entries = Array.from(list, (file) => ({ name: file.webkitRelativePath || file.name, file }));
      const { added, skipped } = await readFiles(entries, state().files);
      const current = state().files;
      if (added.some((f) => validatePath(f.name, current)))
        return toast.error("Files changed during import. Try again.");
      if (added.length) {
        const directory = entries.some((entry) => entry.file.webkitRelativePath);
        const imported = added.map((f, i) => (directory && i ? { ...f, closed: -1 } : f));
        state().updateWorkspace([...current, ...imported], added[0].id);
        show(!mobile);
        toast.success(
          added.length + (added.length === 1 ? " file" : " files") + " added to this browser",
        );
      }
      if (skipped.length)
        toast.info(
          skipped.length + " skipped · duplicate, excluded, unreadable or over workspace limits",
        );
    } finally {
      setImporting(false);
    }
  }

  const hits = shown ? searchFiles(files, query) : [];
  const explorer = shown && (
    <div className="flex h-full min-h-0 flex-col gap-2 bg-surface p-2">
      <div className="flex items-center justify-between">
        <span className="pl-1 text-xs font-semibold tracking-wider text-muted uppercase">Workspace</span>
        <Button
          size="icon"
          variant="ghost"
          aria-label="New file"
          title="New file"
          onClick={() => rename(null)}
        >
          <FilePlus2 className="size-4" />
        </Button>
      </div>
      <div className="flex gap-1">
        <Button
          className="flex-1"
          size="sm"
          variant="outline"
          disabled={importing}
          onClick={() => picker.current?.click()}
        >
          <Upload className="size-3.5" />
          Open files
        </Button>
        <Button
          className="flex-1"
          size="sm"
          variant="outline"
          disabled={importing}
          onClick={() => folder.current?.click()}
        >
          <FolderOpen className="size-3.5" />
          Folder
        </Button>
      </div>
      <ProjectActions disabled={importing} />
      <label className="relative">
        <Search className="absolute top-3 left-2 size-4 text-muted" />
        <input
          type="search"
          className={field + " pl-8"}
          placeholder="Search files and code"
          aria-label="Search workspace"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <div className="min-h-0 flex-1 overflow-auto">
        {!query.trim() && <Intelligence select={selected} />}
        {query.trim() ? (
          <>
            <p role="status" className="p-2 text-xs text-muted">
              {hits.length === 100 ? "First 100" : hits.length} {hits.length === 1 ? "match" : "matches"}
            </p>
            {hits.map(({ file, line, text }) => (
              <button
                key={file.id + ":" + line}
                className="block w-full rounded p-2 text-left text-xs hover:bg-surface-2"
                onClick={() => selected(file, line)}
              >
                <span className="block truncate text-accent">
                  {file.name}
                  {line ? " · L" + line : ""}
                </span>
                {text && <code className="block truncate">{text}</code>}
              </button>
            ))}
          </>
        ) : (
          <Tree files={files.filter((f) => !f.deleted)} select={selected} rename={rename} />
        )}
        {!!deleted.length && (
          <details className="mt-3 border-t border-border py-2 text-xs">
            <summary className="cursor-pointer p-1 text-muted">Trash ({deleted.length})</summary>
            {deleted.map((file) => (
              <button
                key={file.id}
                className="block w-full truncate p-2 text-left hover:bg-surface-2"
                onClick={() => selected(file)}
              >
                Restore {file.name}
              </button>
            ))}
          </details>
        )}
      </div>
      {last && last.closed! > 0 && (
        <Button size="sm" variant="outline" onClick={() => selected(last)}>
          <History className="size-3.5" />
          Reopen closed tab
        </Button>
      )}
      <p className="px-1 text-xs leading-relaxed text-muted">
        {importing
          ? "Reading files…"
          : "Browser copies only. Local files use AI only when you request it."}
      </p>
    </div>
  );

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDropCapture={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.stopPropagation();
        e.preventDefault();
        setDragging(false);
        void load(e.dataTransfer.files);
      }}
    >
      <input
        hidden
        multiple
        type="file"
        ref={picker}
        aria-label="Import files"
        onChange={(e) => {
          if (e.target.files) void load(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        hidden
        multiple
        type="file"
        ref={folder}
        {...{ webkitdirectory: "" }}
        aria-label="Import folder"
        onChange={(e) => {
          if (e.target.files) void load(e.target.files);
          e.target.value = "";
        }}
      />
      <div className="flex items-center border-b border-border bg-surface">
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0"
          aria-expanded={shown}
          aria-label="File explorer"
          title="File explorer (Ctrl/Cmd+Shift+E)"
          onClick={() => show(!shown)}
        >
          <FolderTree className={shown ? "size-4 text-accent" : "size-4"} />
        </Button>
        <FileTabs rename={rename} />
      </div>
      <div className="flex min-h-0 flex-1">
        {mobile ? (
          <Sheet open={shown} onOpenChange={show}>
            <SheetContent title="File explorer" className="[&>div:last-child]:p-0">
              {explorer}
            </SheetContent>
          </Sheet>
        ) : (
          shown && (
            <nav aria-label="File explorer" className="w-64 shrink-0 border-r border-border">
              {explorer}
            </nav>
          )
        )}
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </div>
      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-40 grid place-items-center rounded-xl border-2 border-dashed border-accent bg-background/90 text-accent">
          Drop files into workspace
        </div>
      )}
      {path !== undefined && <PathDialog file={path} close={() => setPath(undefined)} />}
    </div>
  );
}
