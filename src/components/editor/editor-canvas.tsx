import { useEffect, useState, type ComponentType } from "react";
import { MAX_FILE, LARGE_FILE } from "@/lib/codesense/analysis";
import { getActiveFile, useCodesense } from "@/lib/codesense/store";
import { EditorSkeleton } from "./editor-skeleton";

export function EditorCanvas() {
  const file = useCodesense(getActiveFile);
  const [failed, setFailed] = useState(false);
  const [Pane, setPane] = useState<ComponentType | null>(null);

  useEffect(() => {
    let cancelled = false;
    void import("./monaco-pane").then((mod) => {
      if (!cancelled) setPane(() => mod.MonacoPane);
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => {
      cancelled = true;
    };
  }, []);

  if (failed) throw Error("Editor module unavailable");
  if (file.content.length > MAX_FILE) {
    return (
      <div className="p-4 text-sm">
        <p>Draft exceeds the one million character limit. Save a copy before reducing it.</p>
        <button className="mt-3 underline" onClick={() => {
          const url = URL.createObjectURL(new Blob([file.content], { type: "text/plain" }));
          const link = document.createElement("a");
          link.href = url;
          link.download = file.name;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }}>Download full draft</button>
      </div>
    );
  }
  if (!Pane) return <EditorSkeleton />;
  return (
    <div className="flex h-full flex-col">
      {file.content.length > LARGE_FILE && (
        <p role="status" className="px-3 py-1 text-xs text-muted">Large file · Automatic analysis and wrapping paused</p>
      )}
      <div className="min-h-0 flex-1"><Pane /></div>
    </div>
  );
}
