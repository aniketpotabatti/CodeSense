import type { FileTab, ReviewRisk } from "./types.ts";

export type Finding = ReviewRisk & {
  id: string;
  origin: "Review" | "Local scan";
  status: "Open" | "Dismissed" | "Resolved";
  repeated: boolean;
};
export type FileReview = {
  source: FileTab;
  findings: Finding[];
  absent: number;
  scanning: boolean;
  failed: boolean;
};
export type Reviews = Record<string, FileReview>;

export function reconcile(
  source: FileTab,
  risks: ReviewRisk[],
  local: ReviewRisk[] | null,
  previous?: FileReview,
): FileReview {
  const old = previous?.findings.filter((f) => local !== null || f.origin === "Review") ?? [];
  const remaining = new Set(old);
  const lines = source.content.split("\n");
  const prior = previous?.source.content.split("\n") ?? [];
  function convert(risk: ReviewRisk, origin: Finding["origin"]): Finding {
    const line =
      Number.isInteger(risk.line) && risk.line! > 0 && risk.line! <= lines.length
        ? risk.line
        : null;
    const earlier = old.find(
      (f) =>
        remaining.has(f) &&
        f.origin === origin &&
        f.msg === risk.msg &&
        (f.line === line ||
          (f.line && line && prior[f.line - 1]?.trim() === lines[line - 1].trim())),
    );
    if (earlier) remaining.delete(earlier);
    return {
      ...risk,
      endLine: line && risk.endLine && risk.endLine <= lines.length ? risk.endLine : undefined,
      line,
      id: crypto.randomUUID(),
      origin,
      repeated: !!earlier,
      status: earlier?.status === "Dismissed" ? "Dismissed" : "Open",
    };
  }
  const findings = [
    ...risks.map((r) => convert(r, "Review")),
    ...(local ?? []).map((r) => convert(r, "Local scan")),
  ];
  return { source, findings, absent: remaining.size, scanning: false, failed: local === null };
}

export function correction(source: FileTab, risk: ReviewRisk) {
  const fix = risk.fix;
  if (!fix || !risk.line || !fix.original || fix.original === fix.replacement) return;
  const index = source.content.indexOf(fix.original);
  if (index < 0 || source.content.lastIndexOf(fix.original) !== index) return;
  const start = source.content.slice(0, index).split("\n").length;
  if (risk.line < start || risk.line >= start + fix.original.split("\n").length) return;
  return (
    source.content.slice(0, index) +
    fix.replacement +
    source.content.slice(index + fix.original.length)
  );
}

export type Row = { file: FileTab; finding: Finding; stale: boolean };
export function markdown(rows: Row[]) {
  const safe = (s: string) =>
    s
      .replace(/\s+/g, " ")
      .replace(/[\\\x60*_<>#[\]()!|]/g, "\\$&")
      .replaceAll("@", "@​");
  return [
    "## CodeSense review",
    ...rows.map(
      ({ file, finding: f, stale }) =>
        "- **" +
        f.severity +
        " · " +
        safe(file.name) +
        (f.line ? ":" + f.line + (f.endLine ? "–" + f.endLine : "") : " · file-wide") +
        "** (" +
        f.status +
        (stale ? ", outdated" : "") +
        ", " +
        f.origin +
        ", confidence " +
        (f.confidence ?? "unspecified") +
        ", unverified) — " +
        safe(f.msg) +
        (f.explanation ? " " + safe(f.explanation) : "") +
        (f.suggestion ? " Suggested change — " + safe(f.suggestion) : ""),
    ),
  ].join("\n");
}
