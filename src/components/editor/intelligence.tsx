import { useEffect, useMemo, useState } from "react";
import type { FileTab } from "@/lib/codesense/types";
import type { Index, metrics, Source } from "@/lib/codesense/intelligence";
import type { Job } from "@/lib/codesense/intelligence.worker";
import { compareRuns, executed } from "@/lib/codesense/evidence";
import { useCodesense, getActiveFile } from "@/lib/codesense/store";

function useAnalysis<T>(job: Job) {
  const [result, set] = useState<{ job: Job; value: T | null }>();
  useEffect(() => {
    let worker: Worker | undefined;
    const fail = () => {
      worker?.terminate();
      set({ job, value: null });
    };
    const timer = setTimeout(() => {
      try {
        worker = new Worker(
          new URL("../../lib/codesense/intelligence.worker.ts", import.meta.url),
          { type: "module" },
        );
        worker.onmessage = (e) => {
          clearTimeout(timeout);
          worker?.terminate();
          set({ job, value: e.data });
        };
        worker.onerror = fail;
        worker.postMessage(job);
      } catch {
        fail();
      }
    }, 150);
    const timeout = setTimeout(fail, 15000);
    return () => {
      clearTimeout(timer);
      clearTimeout(timeout);
      worker?.terminate();
    };
  }, [job]);
  return result?.job === job ? result.value : undefined;
}

function source({ id, name, content, language }: FileTab): Source {
  return { id, name, content, language };
}
type Select = (file: FileTab, line: number) => void;
export function Intelligence({ select }: { select: Select }) {
  const [open, set] = useState(false);
  return (
    <details
      className="rounded-md border border-border p-2 text-xs"
      onToggle={(e) => set(e.currentTarget.open)}
    >
      <summary className="cursor-pointer font-medium">Code intelligence</summary>
      {open && <Navigation select={select} />}
    </details>
  );
}
function Navigation({ select }: { select: Select }) {
  const files = useCodesense((s) => s.files);
  const file = useCodesense(getActiveFile);
  const job = useMemo(
    () => ({ files: files.filter((f) => !f.deleted).map(source), active: file.id }),
    [files, file.id],
  );
  const index = useAnalysis<Index>(job);
  function link(id: string, line: number, label: string) {
    const f = files.find((item) => item.id === id);
    return (
      f && (
        <button
          type="button"
          className="block w-full truncate py-1 text-left text-accent hover:underline"
          title={label}
          onClick={() => select(f, line)}
        >
          {label}
        </button>
      )
    );
  }
  return (
    <div className="max-h-60 space-y-2 overflow-auto pt-2">
      <details>
        <summary className="cursor-pointer text-muted">Language support</summary>
        <p>
          Local imports, symbols and syntax metrics · JavaScript and TypeScript, including JSX and
          TSX.
        </p>
        <p>
          Profile estimates · JavaScript, TypeScript, Python, Go, Java and Rust. Other languages use
          generic patterns.
        </p>
        <p>
          Security patterns · all text, with extra JavaScript, TypeScript and Python rules. Line and
          duplicate counts · all text. AI tools accept text and depend on the provider.
        </p>
      </details>
      {!index ? (
        <p>{index === null ? "Analysis unavailable." : "Indexing workspace…"}</p>
      ) : !["javascript", "typescript"].includes(file.language) ? (
        <p>Open a JavaScript or TypeScript file for symbol navigation.</p>
      ) : (
        <>
          {!!index.skipped.length && <p>Could not parse {index.skipped.join(", ")}</p>}
          <h4 className="font-semibold">Local imports</h4>
          {!index.imports.length && <p className="text-muted">No relative imports</p>}
          {index.imports.map(({ path, target }, i) => (
            <div key={i}>
              {target ? link(target.id, 1, path + " → " + target.name) : path + " · unresolved"}
            </div>
          ))}
          <h4 className="font-semibold">Module symbols</h4>
          <p className="text-muted">
            Reference candidates match names and may include shadowed variables.
          </p>
          {index.symbols.map((symbol, i) => (
            <details key={symbol.name + i}>
              <summary className="cursor-pointer break-all">
                {symbol.name} · {symbol.type} ({symbol.references.length})
              </summary>
              {link(
                symbol.definition.id,
                symbol.definition.line,
                "Definition · " + symbol.definition.name + ":" + symbol.definition.line,
              )}
              {symbol.references.slice(0, 100).map((r, j) => (
                <div key={j}>{link(r.id, r.line, "Reference · " + r.name + ":" + r.line)}</div>
              ))}
              {symbol.references.length > 100 && <p>First 100 references shown</p>}
            </details>
          ))}
        </>
      )}
    </div>
  );
}

function Reports() {
  const [reports, set] = useState<Partial<Record<string, Map<string, boolean>>>>({});
  const [error, warn] = useState("");
  const comparison =
    reports.Before && reports.After ? compareRuns(reports.Before, reports.After) : undefined;
  return (
    <details>
      <summary className="cursor-pointer">Attach executed test reports</summary>
      <p>
        Choose matching Jest or Vitest JSON results for these revisions. Only passed and failed
        assertions count. CodeSense does not run tests or verify report provenance.
      </p>
      {["Before", "After"].map((label) => (
        <label key={label} className="block">
          {label} report{" "}
          <input
            type="file"
            accept=".json"
            className="max-w-full"
            onChange={async (e) => {
              const input = e.currentTarget;
              const file = input.files?.[0];
              set((prev) => ({ ...prev, [label]: undefined }));
              warn("");
              if (!file) return;
              try {
                if (file.size > 5000000) throw Error();
                const data = executed(await file.text());
                if (input.files?.[0] === file) set((prev) => ({ ...prev, [label]: data }));
              } catch {
                warn("Choose a valid JSON report under 5 MB with executed assertions.");
              }
            }}
          />
        </label>
      ))}
      {error && <p role="alert">{error}</p>}
      {comparison === null && <p>Executed test names differ. Comparison unavailable.</p>}
      {comparison && (
        <p role="status">
          Reported passes · {comparison.before}/{comparison.total} → {comparison.after}/
          {comparison.total}
        </p>
      )}
    </details>
  );
}

export function ComparisonMetrics({ file, modified }: { file: FileTab; modified: string }) {
  const job = useMemo(
    () => ({ before: source(file), after: { ...source(file), content: modified } }),
    [file, modified],
  );
  const pair = useAnalysis<ReturnType<typeof metrics>[]>(job);
  if (!pair)
    return (
      <p className="text-xs">
        {pair === null ? "Comparison unavailable." : "Measuring selected changes…"}
      </p>
    );
  const [before, after] = pair;
  return (
    <section
      aria-label="Refactor metrics"
      className="max-h-[26dvh] space-y-1 overflow-auto rounded-md border border-border p-2 text-xs"
    >
      <p className="font-semibold">Before → Selected changes · {file.language}</p>
      <p>
        Measured lines · {before.lines} → {after.lines} · Repeated blocks · {before.duplicates} →{" "}
        {after.duplicates}
      </p>
      <p>
        Cyclomatic · {before.complexity ?? "—"} → {after.complexity ?? "—"} · Max nesting ·{" "}
        {before.depth ?? "—"} → {after.depth ?? "—"}
      </p>
      <p className="text-muted">
        {before.method} → {after.method} · Repeats count extra matching windows of three nonblank
        lines.
      </p>
      <Reports />
    </section>
  );
}
