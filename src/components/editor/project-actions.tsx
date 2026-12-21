import { persistent } from "@/lib/codesense/privacy";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { switchProject, useCodesense } from "@/lib/codesense/store";
import { newFile } from "@/lib/codesense/workspace";

export function ProjectActions({ disabled }: { disabled: boolean }) {
  const temporary = useCodesense(s => !persistent(s.settings));
  const project = useCodesense((s) => s.project);
  const recent = useCodesense((s) => s.recent);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function openArchive(file: File) {
    setBusy(true);
    try {
      const { importZip } = await import("@/lib/codesense/archive");
      const { added, skipped } = await importZip(file);
      if (
        skipped.length &&
        !confirm(
          skipped.length +
            " excluded, duplicate or unsupported files skipped. Open the remaining " +
            added.length +
            " files?",
        )
      )
        return;
      await switchProject({
        id: crypto.randomUUID(),
        name: file.name.replace(/\.zip$/i, "") || "Imported workspace",
        files: added.map((f, i) => (i ? { ...f, closed: -1 } : f)),
        activeFileId: added[0].id,
      });
    } catch {
      toast.error(
        "Choose a valid, unencrypted ZIP with safe paths and UTF-8 files. Limit 5 MB total and 1 MB per file.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    setBusy(true);
    try {
      const { exportZip } = await import("@/lib/codesense/archive");
      const blob = await exportZip(useCodesense.getState().files);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = project.name + ".zip";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch {
      toast.error("Could not export this workspace. Download individual files to keep a copy.");
    } finally {
      setBusy(false);
    }
  }

  function select(value: string) {
    if (value !== "new" && value !== "reset") return void switchProject(value);
    const reset = value === "reset";
    if (
      reset &&
      !confirm(
        "Reset " +
          project.name +
          "? All files, tabs and trash in this workspace will be replaced by one blank file. Export a ZIP first to keep your work.",
      )
    )
      return;
    const name = reset ? project.name : prompt("Workspace name")?.trim();
    if (!name) return;
    const file = newFile("untitled.ts");
    void switchProject({
      id: reset ? project.id : crypto.randomUUID(),
      name,
      files: [file],
      activeFileId: file.id,
    });
  }

  return (
    <fieldset disabled={busy || disabled} className="grid min-w-0 gap-2">
      <select
        aria-label="Recent workspaces"
        className="w-full truncate rounded-md border border-border bg-background p-2 text-sm focus-visible:ring-1 focus-visible:ring-accent"
        value={project.id}
        disabled={!temporary && !recent.length}
        onChange={(event) => select(event.target.value)}
      >
        {(recent.length ? recent : [project]).map((p) => (
          <option key={p.id} value={p.id}>
            {temporary ? "Temporary · " + p.name : p.name}
          </option>
        ))}
        <option value="new">New workspace…</option>
        <option value="reset">Reset workspace…</option>
      </select>
      <input
        ref={input}
        hidden
        type="file"
        accept=".zip"
        aria-label="ZIP archive"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void openArchive(file);
        }}
      />
      <div className="grid grid-cols-2 gap-1">
        <Button
          size="sm"
          variant="outline"
          disabled={!temporary && !recent.length}
          onClick={() => input.current?.click()}
        >
          Import ZIP
        </Button>
        <Button size="sm" variant="outline" onClick={download}>
          Export ZIP
        </Button>
      </div>
    </fieldset>
  );
}
