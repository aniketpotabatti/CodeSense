import type { FileTab, ReviewRisk } from "./types";
import type { ComplexityReport } from "./complexity";

export const LARGE_FILE = 100_000;
export const MAX_FILE = 1_000_000;

type Results = { profile: ComplexityReport; audit: ReviewRisk[] };

// Each job owns its worker so a superseded CPU-bound scan can be stopped immediately.
export function analyze<T extends keyof Results>(file: FileTab, mode: T, signal: AbortSignal) {
  return new Promise<Results[T]>((resolve, reject) => {
    signal.throwIfAborted();
    if (file.content.length > MAX_FILE) throw Error("File too large. Select a smaller file to analyze.");
    const worker = new Worker(new URL("./analysis.worker.ts", import.meta.url), { type: "module" });
    const timeout = window.setTimeout(() => fail("Analysis timed out. Try a smaller file."), 15000);
    function stop() {
      worker.terminate();
      window.clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
    }
    function fail(message: string) {
      stop();
      reject(new Error(message));
    }
    function abort() { fail("Analysis cancelled."); }
    signal.addEventListener("abort", abort, { once: true });
    worker.onerror = () => fail("Local analysis failed. Retry the scan.");
    worker.onmessage = event => {
      stop();
      resolve(event.data);
    };
    worker.postMessage({ file, mode });
  });
}
