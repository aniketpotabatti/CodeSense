import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useCodesense, getActiveFile } from "@/lib/codesense/store";
import { matches } from "@/lib/codesense/editing";
import { correction, markdown, type Finding, type Row } from "@/lib/codesense/findings";
import type { FileTab, ReviewSeverity } from "@/lib/codesense/types";
import { openFile } from "./workspace";
import { RefactorDiffDialog } from "./refactor-diff-dialog";

const state = useCodesense.getState;
const colors: Record<ReviewSeverity, string> = {
  critical: "text-destructive",
  high: "text-destructive",
  medium: "text-amber-500",
  low: "text-accent",
};
const levels = Object.keys(colors) as ReviewSeverity[];

export function ReviewAnnotations() {
  const file = useCodesense(getActiveFile);
  const editor = useCodesense((s) => s.editor);
  const review = useCodesense((s) => s.reviews[s.activeFileId]);
  const focused = useCodesense((s) => s.focusedFinding);
  useEffect(() => {
    if (!editor || !review || !matches(review.source, file)) return;
    const markers = editor.createDecorationsCollection();
    function paint() {
      const model = editor?.getModel();
      if (!model || model.uri.path !== "/" + file.id) return;
      markers.set(
        (review?.findings ?? []).flatMap((f) => {
          if ((f.status !== "Open" && f.id !== focused) || !f.line || f.line > model.getLineCount())
            return [];
          const end = Math.min(f.endLine ?? f.line, model.getLineCount());
          return [
            {
              range: {
                startLineNumber: f.line,
                startColumn: 1,
                endLineNumber: end,
                endColumn: model.getLineMaxColumn(end),
              },
              options: {
                isWholeLine: true,
                className: focused === f.id ? "review-focus" : "review-line",
                linesDecorationsClassName: "review-gutter review-" + f.severity,
                after: {
                  content:
                    "  · " +
                    f.severity.toUpperCase() +
                    " · " +
                    f.msg.replace(/\s+/g, " ").slice(0, 80),
                  inlineClassName: "review-note review-" + f.severity,
                },
              },
            },
          ];
        }),
      );
    }
    paint();
    const change = editor.onDidChangeModel(paint);
    return () => {
      change.dispose();
      markers.clear();
    };
  }, [editor, review, file, focused]);
  return null;
}

function exportSelected(rows: Row[]) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([markdown(rows)], { type: "text/markdown" }));
  link.download = "review-findings.md";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export function ReviewFindings() {
  const files = useCodesense((s) => s.files);
  const reviews = useCodesense((s) => s.reviews);
  const active = useCodesense((s) => s.activeFileId);
  const feedback = useCodesense((s) => s.feedback);
  const [level, filter] = useState("All");
  const [status, show] = useState("All");
  const [selected, choose] = useState<string[]>([]);
  const [diff, preview] = useState<{ source: FileTab; modified: string }>();
  const groups = files.filter((f) => !f.deleted && reviews[f.id]);
  if (!groups.length) return null;
  const all: Row[] = groups.flatMap((file) =>
    reviews[file.id].findings.map((finding) => ({
      file,
      finding,
      stale: !matches(reviews[file.id].source, file),
    })),
  );
  const visible = all.filter(
    (r) =>
      (level === "All" || r.finding.severity === level) &&
      (status === "All" || r.finding.status === status || (status === "Outdated" && r.stale)),
  );
  const checked = all.filter((r) => selected.includes(r.finding.id));
  function mark({ file, finding }: Row, status: Finding["status"]) {
    const review = reviews[file.id];
    useCodesense.setState({
      focusedFinding: undefined,
      reviews: {
        ...reviews,
        [file.id]: {
          ...review,
          findings: review.findings.map((f) => (f.id === finding.id ? { ...f, status } : f)),
        },
      },
    });
  }
  const field = "min-w-0 flex-1 rounded border border-border bg-background p-2 text-xs";
  return (
    <section className="my-4 space-y-3 text-sm" aria-label="Review findings">
      <h3 className="font-semibold">Findings · {all.length}</h3>
      <div className="flex flex-wrap gap-2 text-xs">
        {levels.map((l) => (
          <span key={l} className={colors[l] + " capitalize"}>
            {l} {all.filter((r) => r.finding.severity === l).length}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <select
          className={field}
          aria-label="Filter severity"
          value={level}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="All">All severities</option>
          {levels.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
        <select
          className={field}
          aria-label="Filter status"
          value={status}
          onChange={(e) => show(e.target.value)}
        >
          <option value="All">All statuses</option>
          {["Open", "Dismissed", "Resolved", "Outdated"].map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span>{checked.length} selected across filters</span>
        <Button
          variant="outline"
          size="sm"
          disabled={!checked.length}
          onClick={() => exportSelected(checked)}
        >
          Export selected
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={!checked.length}
          onClick={() =>
            navigator.clipboard.writeText(markdown(checked)).then(
              () => toast.success("PR comment copied"),
              () => toast.error("Clipboard unavailable. Export selected findings instead."),
            )
          }
        >
          Copy PR comment
        </Button>
      </div>
      {groups.map((file) => {
        const review = reviews[file.id];
        const rows = visible.filter((r) => r.file.id === file.id);
        const stale = !matches(review.source, file);
        if (!rows.length && file.id !== active) return null;
        return (
          <section key={file.id} className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <strong className="break-all">
                {file.name} · {rows.length}/{review.findings.length}
              </strong>
              <Button
                size="sm"
                variant="outline"
                disabled={review.scanning}
                onClick={() => {
                  openFile(file);
                  void state().runReview("manual");
                }}
              >
                Recheck {file.name}
              </Button>
            </div>
            {stale && (
              <p className="text-xs text-amber-500">
                Outdated findings · Recheck to update locations and fixes.
              </p>
            )}
            {review.scanning ? (
              <p role="status">Scanning locally…</p>
            ) : review.failed ? (
              <p>Local scan unavailable.</p>
            ) : null}
            {!!review.absent && (
              <p className="text-xs text-muted">
                {review.absent} previous findings were not reported again. Resolution is unverified.
              </p>
            )}
            {!rows.length && <p className="text-muted">No matching findings.</p>}
            {rows.map((row) => {
              const f = row.finding;
              const modified =
                !stale && f.status === "Open" ? correction(review.source, f) : undefined;
              const location =
                file.name +
                (f.line ? ":" + f.line + (f.endLine ? "–" + f.endLine : "") : " · file-wide");
              return (
                <article
                  key={f.id}
                  className="space-y-2 rounded-md border border-border p-3 [overflow-wrap:anywhere]"
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      disabled={review.scanning}
                      aria-label={"Select " + location + " " + f.msg}
                      checked={selected.includes(f.id)}
                      onChange={(e) =>
                        choose(
                          e.target.checked
                            ? [...selected, f.id]
                            : selected.filter((id) => id !== f.id),
                        )
                      }
                    />
                    <strong className={colors[f.severity] + " uppercase"}>{f.severity}</strong>
                    <span>
                      {f.status}
                      {f.repeated ? " · Reported again" : ""}
                    </span>
                    <button
                      className="break-all text-accent underline disabled:text-muted"
                      disabled={stale}
                      onClick={() => {
                        useCodesense.setState({ focusedFinding: f.id });
                        openFile(file, f.line ?? 1);
                        window.dispatchEvent(new Event("codesense-review-jump"));
                      }}
                    >
                      {location}
                    </button>
                  </div>
                  <p className="font-medium">{f.msg}</p>
                  {f.explanation && <p>{f.explanation}</p>}
                  {f.suggestion && <p>Suggested change · {f.suggestion}</p>}
                  <p className="text-xs text-muted">
                    {f.origin} · Confidence {f.confidence ?? "unspecified"} · Not independently
                    verified
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {modified !== undefined && (
                      <Button
                        size="sm"
                        disabled={stale || f.status !== "Open"}
                        onClick={() => {
                          openFile(file);
                          preview({ source: review.source, modified });
                        }}
                      >
                        Preview fix
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={stale}
                      onClick={() =>
                        useCodesense.setState({
                          ask: {
                            source: review.source,
                            insight: [location, f.msg, f.explanation, f.suggestion]
                              .filter(Boolean)
                              .join("\n"),
                            question:
                              "Explain why this finding matters, how to reproduce it and how to verify a minimal correction.",
                          },
                        })
                      }
                    >
                      Explain finding
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={review.scanning}
                      onClick={() => mark(row, f.status === "Dismissed" ? "Open" : "Dismissed")}
                    >
                      {f.status === "Dismissed" ? "Reopen" : "Dismiss finding"}
                    </Button>
                    {f.status !== "Dismissed" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={review.scanning}
                        onClick={() => mark(row, f.status === "Resolved" ? "Open" : "Resolved")}
                      >
                        {f.status === "Resolved" ? "Reopen" : "Mark resolved"}
                      </Button>
                    )}
                    {(["up", "down"] as const).map((kind) => (
                      <button
                        key={kind}
                        className="rounded p-2 text-xs text-muted aria-pressed:text-accent"
                        aria-pressed={feedback[f.id] === kind}
                        onClick={() => state().rateFeedback(f.id, kind)}
                      >
                        {kind === "up" ? "Helpful" : "Not helpful"}
                      </button>
                    ))}
                  </div>
                </article>
              );
            })}
          </section>
        );
      })}
      {diff && (
        <RefactorDiffDialog
          file={diff.source}
          original={diff.source.content}
          modified={diff.modified}
          onClose={() => preview(undefined)}
          onApply={(text) => {
            if (state().applyEdit(diff.source, text, "Before finding fix")) preview(undefined);
          }}
        />
      )}
    </section>
  );
}
